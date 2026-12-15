// DeepStack agent loop — read → (AI-tune) → decide → (optionally) act.
// Pair-agnostic: operates on whichever pair PAIR selects (default sbtc-stx).
//
// Each cycle: safety gate → (if LP enabled) move toward target LP allocation →
// else rebalance free inventory toward the target x/y value split via swaps.
// OBSERVE by default; LIVE requires --live AND --yes-mainnet, mainnet-only, caps and fee
// headroom. There is no interactive per-transaction confirmation: each broadcast is followed
// by waiting for it to confirm on chain (waitForTx) before the cycle goes on. Capped at
// --max-trades successful XYK trades over the agent's lifetime (persisted, journal/xyk-trades.json).
//
//   npm run m1:agent
//   PAIR=stx-aeusdc npm run m1:agent -- --interval 60
//   TARGET_LP_FRACTION=0.3 npm run m1:agent -- --live --yes-mainnet

import { getWallet, getStxBalance, getTokenBalance, getLpBalance, type Wallet } from "./wallet.js";
import { getPoolState } from "../pool.js";
import { getWithdrawQuote } from "./quotes.js";
import { activePool, contractId, tokenId, type Token } from "./contracts.js";
import {
  buildSwapYForX,
  buildSwapXForY,
  buildAddLiquidity,
  buildWithdrawLiquidity,
  type BuiltTx,
} from "./actions.js";
import { decide, decideLp, tradableInventory, worthTrading, defaultParams, bandBpsFromVol, exceedsPoolShare, decideExecTiming, dlmmLiveGate, xykLiveGate, flashLiveGate, useFlashRoute, FLASH_RECEIVER_ADDS_CAPACITY, nextDlmmCounters, nextFlashCounters, type Inventory, type AgentParams } from "./agent.js";
import { loadDlmmCounters, saveDlmmCounters, dlmmFailstreakStatePath } from "./dlmm-failstreak-state.js";
import { extraDlmmPairs, extraPairsLive, pairSetting } from "./dlmm-pairs.js";
import { extraPairsValueY } from "./dlmm-extra-value.js";
import { xykHoldReasonForPendingReadd, loadPending, pendingStatePath } from "./dlmm-pending-state.js";
import { allocate, pendingReaddClaims, reservationAlert, xykInventory, STX as STX_KEY } from "./reservation.js";
import { readOwnerClaims } from "./owner-claims.js";
import { existsSync as fileExists } from "node:fs";
import { loadFlashCounters, saveFlashCounters } from "./flash-failstreak-state.js";
import { flashRebalanceOnce } from "../m2/flash-rebalance-exec.js";
import { defaultExperimentConfig, loadExperimentState, saveExperimentState, experimentDecision, recordRebalance } from "./experiment.js";
import { scanCrossPools } from "./crosspool.js";
import { scanStstxGap } from "./ststx-gap.js";
import { recenterOnce, resolveToken, stxPriceUsd, ftBalance, dlmmVol, pinnedHalfWidth } from "./dlmm-recenter-exec.js";
import { readUserPosition } from "./dlmm-position.js";
import { loadDeposit, feesEarned } from "./dlmm-fees.js";
import { DLMM_POOLS, readDlmmState, pinMismatch } from "./dlmm-read.js";
import { isKilled, killedSinceMs } from "./kill.js";
import { tuneParams, type MarketState, type TunedParams } from "./ai/tune.js";
import { getExternalMid, assessSafety, defaultSafetyParams, type SafetyResult } from "./safety.js";
import { checkNonceSafety } from "./nonce-safety.js";
import { type DlmmPairSample } from "./metrics.js";
import { recordSample, loadHistory, adjustLpBasis, currentDrawdown, loadCapitalFlows, withdrawnStx, withdrawnUsd, loadWalletMigrations } from "./metrics.js";
import { loadXykTrades, saveXykTrades, loadDrawdownBaseline, saveDrawdownBaseline, baselineMismatch, drawdownBaselinePath, drawdownInputs } from "./risk-state.js";
import { decideAllocation, defaultAllocationParams, type Regime } from "./allocation.js";
import { decideHaven, defaultHavenParams } from "./haven.js";
import { trendObserveStep } from "./trend-io.js";
import { cacheAfterDeposit, checkEmptyPosition } from "./dlmm-value-guard.js";
import { realizedVolDaily } from "./lvr.js";
import { appendJournal, pingHealthcheck, takeJournalWriteFailures } from "./journal.js";
import {
  type SafetyEvent, pingStatus, formatAlertBody, killEvent, haltEvents, xykAbortEvent, tradeCapEvent,
  feeReserveEvent, freeBytes, diskEvent, journalEvent, envPositive,
} from "./alerts.js";
import { publishMetrics, isPublishConfigured } from "./publish.js";
import { withRpc, hiroFetch, atChainTip, currentChainTip } from "./rpc.js";
import { nodeAccountNonce } from "./tip-balances.js";
import { readInconsistency, type WalletRead } from "./read-consistency.js";
import { rpcUsage, budgetStatus, rpcBudgetPerMin, rpcBudgetAlertPct } from "./rpc-budget.js";
import { findArb } from "./arb.js";
import { paperPnl, btcFundingRate8h } from "./hedged-paper.js";
import { createSupervisor, briefError, type Supervisor } from "./supervise.js";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Per-tick journal record (audit trail); assembled across act()/refuse()/broadcastResult()
// and flushed once per tick in step(). See src/m1/journal.ts.
let tickJournal: Record<string, unknown> = {};
let rebalDefer = 0; // consecutive cycles a required rebalance was deferred for better execution
let lastRegime: Regime = "calm"; // latest allocation regime, for the per-cycle haven check

const FEE_USTX = 50_000n;
// Native STX kept back for transaction fees; neither XYK rule may spend it (see tradableInventory).
// Read when used, not at load: .env is loaded later, in main().
const stxFeeReserveUstx = () => BigInt(Math.round(Number(process.env.STX_FEE_RESERVE ?? 50) * 1e6));
// Smallest rebalance worth making, in y units (STX on sbtc-stx): below this the fee outweighs it.
const minTradeValueY = () => Number(process.env.MIN_TRADE_VALUE_Y ?? 5);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lpH = (b: bigint) => Number(b) / 1e6;

function flags() {
  const a = process.argv.slice(2);
  const num = (name: string, def: number) => {
    const i = a.indexOf(name);
    return i !== -1 && Number(a[i + 1]) > 0 ? Number(a[i + 1]) : def;
  };
  return {
    interval: a.includes("--interval") ? num("--interval", 0) : 0,
    live: a.includes("--live"),
    yesMainnet: a.includes("--yes-mainnet"),
    maxTrades: num("--max-trades", 1),
    tuneEvery: num("--tune-every", 10),
  };
}

async function waitForTx(txid: string) {
  for (let i = 0; i < 24; i++) {
    await sleep(5000);
    try {
      const j = await withRpc(async (base) => {
        const r = await hiroFetch(base)(`${base}/extended/v1/tx/${txid}`); // aborted on timeout (C2)
        if (!r.ok) throw new Error(`tx fetch → ${r.status}`);
        return (await r.json()) as { tx_status?: string; tx_result?: { repr?: string } };
      });
      if (j.tx_status && j.tx_status !== "pending") return j;
    } catch {
      // transient — every endpoint down this poll; the next iteration retries
    }
  }
  return { tx_status: "timeout" } as { tx_status: string; tx_result?: { repr?: string } };
}

interface Snapshot {
  midXinY: number;
  inv: Inventory;
  xHuman: number;
  yHuman: number;
  nativeStxMicro: bigint;
  lpBalanceBase: bigint;
  lpValueY: number;
  dlmmValueY: number;
  freeUsdcxValueY: number;
  usdPerStx: number;
  dlmmActiveBin?: number;
  dlmmBinStep?: number;
  dlmmFeesUsdcx?: number;
  dlmmFeesSince?: string;
  dlmmPairs: Record<string, DlmmPairSample>; // extra DLMM pairs (dlmm-pairs.ts), valued in Y
  extraDlmmValueY: number; // their positions plus any free balance nobody else counts
  portfolioY: number;
  externalMid: number | null;
  poolActive: boolean;
  xReserve: number;
  yReserve: number;
  poolFeeBps: number;
  market: MarketState;
  xykShare?: { x: bigint; y: bigint } | null; // the XYK's reservation share this cycle (reservationCycle)
  chainTipHeight?: number; // the block every chain read in this snapshot is pinned to (R105-1)
  walletRead?: WalletRead; // nonce + raw balances at the pinned block, for read-consistency.ts
}

// Value of the DLMM position (if any) PLUS any free (non-DLMM-locked) balance of the pair's
// y-token (e.g. USDCx), both in Y terms — reused so portfolioY (and therefore the drawdown
// safety gate) actually reflects all capital the DLMM side touches, not just what's parked in
// a position. Opt-in via DLMM_OBSERVE_PAIR, matching the DLMM step's own gate (unset = 0, both).
//
// The free-balance half matters as much as the position half: a recenter's withdraw returns
// USDCx to the free wallet before the re-add spends it again, and readMarket()'s own xH/yH only
// ever cover the XYK pair's tokens (sBTC/STX) — USDCx isn't one of them. Omitting it isn't a
// rare edge case, it's a permanent undercount of whatever happens to be sitting loose right now
// (found 2026-08-28, cross-checking the pilot-start baseline against a manual USD reconciliation
// — portfolioY was short by almost exactly the free USDCx balance).
//
// On a read failure this reuses the last successfully-read values rather than 0 — a transient
// Hiro hiccup must not masquerade as this capital suddenly vanishing and falsely spiking the
// drawdown reading (the exact class of bug this function exists to fix, see the 2026-08-21
// false-halt incident: readMarket() used to omit DLMM value entirely).
//
// That cache is only as good as its last write, though — an in-memory `let` starts every
// process restart at 0. Found 2026-09-15: a restart landed exactly on a tick whose DLMM read
// also failed (Hiro's authenticated quota exhausted, throttled unauthenticated fallback
// couldn't complete a 51-bin position read in time), so the "reuse last known value" fallback
// had nothing to reuse — it fell back to 0, understated portfolioY by ~1,900 STX, and the LP
// allocation logic reacted to that corrupted total by deciding to withdraw LP that wasn't
// actually oversized. The broadcast itself happened to also fail, so nothing executed, but the
// decision layer had already acted on bad data — the fix belongs here, not just luck.
// lazyInitDone seeds the cache from the last real value already on disk (recordSample persists
// dlmmValueY/freeUsdcxValueY/stxUsd every successful tick) before ever falling back to 0.
let lastDlmmValueY = 0;
let lastFreeUsdcxValueY = 0;
let lastFreeUsdcxBase: bigint | null = null; // raw free USDCx, for the reservation shadow log
// The last wallet read that passed read-consistency.ts. Not replaced by a read that fails the
// check, so the next read is compared with the last trusted one. In memory only: the first
// cycle after a restart has nothing to compare with.
let lastWalletRead: WalletRead | null = null;
let lastUsdPerStx = 0;
let lazyInitDone = false;
let emptyPositionStreak = 0; // consecutive empty position reads against a deposit record (dlmm-value-guard.ts)

function lazyInitFromDisk(): void {
  if (lazyInitDone) return;
  lazyInitDone = true;
  const hist = loadHistory();
  for (let i = hist.length - 1; i >= 0; i--) {
    const s = hist[i];
    if ((s.dlmmValueY ?? 0) > 0 || (s.freeUsdcxValueY ?? 0) > 0) {
      lastDlmmValueY = s.dlmmValueY ?? 0;
      lastFreeUsdcxValueY = s.freeUsdcxValueY ?? 0;
      lastUsdPerStx = s.stxUsd ?? 0;
      console.log(`  [dlmm-value] seeded cache from disk (t=${s.t}): dlmm ${lastDlmmValueY.toFixed(2)}, free-y ${lastFreeUsdcxValueY.toFixed(2)}`);
      return;
    }
  }
}

async function dlmmPositionValueY(w: Wallet, xToken: Token, midXinY: number): Promise<{ dlmmValueY: number; freeUsdcxValueY: number; usdPerStx: number; activeBin?: number; binStep?: number; feesUsdcx?: number; feesSince?: string }> {
  const pairKey = process.env.DLMM_OBSERVE_PAIR;
  if (!pairKey) return { dlmmValueY: 0, freeUsdcxValueY: 0, usdPerStx: 0 };
  lazyInitFromDisk();
  const last = { dlmmValueY: lastDlmmValueY, freeUsdcxValueY: lastFreeUsdcxValueY, usdPerStx: lastUsdPerStx };
  try {
    const poolDef = DLMM_POOLS.find((p) => p.key === pairKey);
    if (!poolDef) return { dlmmValueY: 0, freeUsdcxValueY: 0, usdPerStx: 0 };
    const st = await readDlmmState(poolDef);
    if (!st) {
      // readDlmmState returns null on any error, including a node without the pinned block
      // (rpc.ts atChainTip): say so, so a lagging node is visible on this path too (review R111-2).
      console.warn(`  [dlmm-value] pool read returned nothing${currentChainTip() ? " at the pinned block" : ""}, reusing last known values (dlmm ${last.dlmmValueY.toFixed(2)}, free-y ${last.freeUsdcxValueY.toFixed(2)})`);
      return last;
    }
    // Recorded for the bin-based vol series (dlmm-recenter.ts binSeriesVolDaily). Taken from a
    // successful pool read only; on any failure below the reused `last` carries no bin, so a
    // stale value can never enter the series.
    const bin = { activeBin: st.activeBinId, binStep: st.binStep };
    if (st.xToken !== tokenId(xToken)) {
      console.warn(`  [dlmm-value] pool x-token (${st.xToken}) isn't the pair's x-token (${tokenId(xToken)}) — skipping DLMM valuation this tick`);
      return last;
    }
    const [pos, xTok, yTok] = await Promise.all([readUserPosition(poolDef, w.address), resolveToken(st.xToken), resolveToken(st.yToken)]);
    const mismatch = pinMismatch(poolDef, st, xTok, yTok); // C4: never value with RPC-substituted tokens/decimals
    if (mismatch) {
      console.warn(`  [dlmm-value] ⛔ pool does not match its pinned definition (${mismatch}) — skipping DLMM valuation this tick`);
      return last;
    }
    // An empty position while our own deposit record says we hold one: a read from before the add
    // (2026-11-21), handled like a failed read (dlmm-value-guard.ts).
    const empty = checkEmptyPosition(pos.bins.length, loadDeposit(), pairKey, w.address, emptyPositionStreak);
    emptyPositionStreak = empty.streak;
    if (empty.warn) console.warn(`  [dlmm-value] ${empty.warn}`);
    if (empty.stale) {
      appendJournal({ t: new Date().toISOString(), type: "dlmm-value-stale", reason: empty.warn, reused: last });
      return last;
    }
    const usdPerStx = await stxPriceUsd();
    lastUsdPerStx = usdPerStx;
    const xValueY = (Number(pos.totalX) / 10 ** xTok.decimals) * midXinY;
    const yValueY = Number(pos.totalY) / 10 ** yTok.decimals / usdPerStx;
    lastDlmmValueY = xValueY + yValueY;

    const freeYBase = await ftBalance(w.address, `${yTok.principal}::${yTok.asset}`);
    lastFreeUsdcxBase = freeYBase;
    lastFreeUsdcxValueY = Number(freeYBase) / 10 ** yTok.decimals / usdPerStx;

    // Fees actually earned, from the recorded deposit and this read of the bins (dlmm-fees.ts).
    let fees: { feesUsdcx?: number; feesSince?: string } = {};
    const dep = loadDeposit();
    if (dep && dep.pool === pairKey && dep.owner === w.address) {
      const f = feesEarned(dep, pos.bins);
      if (f) fees = { feesUsdcx: +(Number(f.feesY) / 10 ** yTok.decimals).toFixed(4), feesSince: dep.t };
    }

    return { dlmmValueY: lastDlmmValueY, freeUsdcxValueY: lastFreeUsdcxValueY, usdPerStx: lastUsdPerStx, ...bin, ...fees };
  } catch (err) {
    console.warn(`  [dlmm-value] read failed, reusing last known values (dlmm ${last.dlmmValueY.toFixed(2)}, free-y ${last.freeUsdcxValueY.toFixed(2)}): ${briefError((err as Error).message)}`);
    return last;
  }
}

// A pending DLMM re-add's withdrawn tokens, in human units, for the sample (the dashboard shows
// them as the DLMM's, not as free balance). Primary pair only; empty when there is none.
const PENDING_DECIMALS: Record<string, [number, number]> = { "sbtc-usdcx": [8, 6], "stx-usdcx": [6, 6], "ststx-stx": [6, 6] };
function pendingReaddAmounts(): { dlmmPendingX?: number; dlmmPendingY?: number } {
  const p = loadPending();
  const dec = p ? PENDING_DECIMALS[p.pair] : undefined; // the pinned decimals once #56's pins land
  if (!p || !dec || p.pair !== process.env.DLMM_OBSERVE_PAIR) return {};
  return { dlmmPendingX: Number(p.xBase) / 10 ** dec[0], dlmmPendingY: Number(p.yBase) / 10 ** dec[1] };
}

// Reservation (docs/WALLET_RESERVATION_DESIGN.md). Stage 1 logged what each venue WOULD be allowed
// to spend under per-venue claims; stage 2 (RESERVATION_MODE=enforce-xyk, the default) makes the XYK
// step size from that share (act -> xykInventory). "shadow" goes back to logging only. Returns the
// XYK's share, or null if it couldn't be computed (the XYK then sizes from nothing: fail closed).
// Journals one "reservation" record per cycle; never throws into the cycle.
const reservationMode = (): "shadow" | "enforce-xyk" => (process.env.RESERVATION_MODE === "shadow" ? "shadow" : "enforce-xyk");
let overclaimStreak = 0; // consecutive cycles with an over-claim (reservationAlert)
let ownTxLastCycle = false; // the previous cycle sent a transaction of ours (the one-cycle grace)
function reservationCycle(snap: Snapshot): { share: { x: bigint; y: bigint } | null; alert: string | null } {
  try {
    const cfg = activePool();
    const key = (t: Token) => (t.native ? STX_KEY : `${t.address}.${t.name}::${t.asset}`);
    const wallet: Record<string, bigint> = { [STX_KEY]: snap.nativeStxMicro, [key(cfg.x)]: snap.inv.xBase };
    const primary = DLMM_POOLS.find((p) => p.key === process.env.DLMM_OBSERVE_PAIR);
    if (primary && lastFreeUsdcxBase !== null) wallet[`${primary.pin.yToken}::${primary.pin.yAsset}`] = lastFreeUsdcxBase;
    const path = pendingStatePath();
    const pending = loadPending(path);
    const unreadable = !pending && fileExists(path) ? [path] : [];
    const pin = pending ? DLMM_POOLS.find((p) => p.key === pending.pair)?.pin : undefined;
    const owner = readOwnerClaims(); // unallocated deposits and owner holds: nothing trades them
    const claims = [...pendingReaddClaims(pending, pin, path), ...owner.claims];
    const a = allocate(wallet, claims, { [STX_KEY]: stxFeeReserveUstx() }, [...unreadable, ...owner.unreadable]);
    const used = tradableInventory(snap.inv, !!cfg.y.native, stxFeeReserveUstx(), !!cfg.x.native);
    const xykWould = { x: a.available.xyk[key(cfg.x)] ?? 0n, y: a.available.xyk[key(cfg.y)] ?? 0n };
    const differs = xykWould.x !== used.xBase || xykWould.y !== used.yBase;
    const al = reservationAlert(a.problems, overclaimStreak, ownTxLastCycle);
    overclaimStreak = al.streak;
    const mode = reservationMode();
    if (differs || a.problems.length) {
      console.log(
        `  [reservation ${mode}] XYK ${mode === "shadow" ? "would see" : "sizes from"} ${xykWould.x} ${cfg.x.symbol} + ${xykWould.y} ${cfg.y.symbol} (sizes from ${used.xBase} + ${used.yBase} today)` +
          (claims.length ? ` | claims: ${claims.map((c) => `${c.venue} ${c.amount} ${c.asset.split("::").pop()}`).join(", ")}` : "") +
          (a.problems.length ? ` | ⚠ ${a.problems.join("; ")}${al.alert ? "" : " (first cycle after our own transaction: skipped quietly)"}` : ""),
      );
    }
    appendJournal({
      t: new Date().toISOString(), type: "reservation", mode,
      wallet: Object.fromEntries(Object.entries(wallet).map(([k, v]) => [k, v.toString()])),
      claims: claims.map((c) => ({ ...c, amount: c.amount.toString() })),
      xykWould: { x: xykWould.x.toString(), y: xykWould.y.toString() },
      xykUses: { x: used.xBase.toString(), y: used.yBase.toString() },
      differs, problems: a.problems, ...(al.alert ? { alert: "reservation" } : {}),
    });
    return { share: xykWould, alert: al.alert ? a.problems.join("; ") : null };
  } catch (err) {
    console.warn(`  [reservation] could not compute (${briefError((err as Error).message)}); the XYK sizes from nothing this cycle`);
    appendJournal({ t: new Date().toISOString(), type: "reservation", error: (err as Error).message });
    return { share: null, alert: `reservation could not be computed: ${(err as Error).message}` };
  }
}

async function readMarket(w: Wallet): Promise<Snapshot> {
  const cfg = activePool();
  const [pool, xBase, yBase, lp, ext, stx] = await Promise.all([
    getPoolState(contractId(cfg.pool)),
    getTokenBalance(w.address, w.network, cfg.x),
    getTokenBalance(w.address, w.network, cfg.y),
    getLpBalance(w.address, w.network),
    getExternalMid(),
    getStxBalance(w.address, w.network),
  ]);
  // The account nonce at the same pinned block, for read-consistency.ts. Mainnet with a pinned tip
  // only (elsewhere the balances come from the unpinned indexer). A failed nonce read skips the
  // check this cycle; it never fails the snapshot.
  let walletRead: WalletRead | undefined;
  if (w.network === "mainnet" && currentChainTip()) {
    try {
      const nonce = await nodeAccountNonce(w.address);
      const balances: Record<string, bigint> = { [cfg.x.symbol]: xBase, [cfg.y.symbol]: yBase, LP: lp };
      if (!cfg.x.native && !cfg.y.native) balances["native STX"] = stx.microStx;
      walletRead = { nonce, balances };
    } catch (err) {
      console.warn(`  [read-check] could not read the account nonce (${briefError((err as Error).message)}); skipping the read check this cycle`);
    }
  }
  const xH = Number(xBase) / 10 ** cfg.x.decimals;
  const yH = Number(yBase) / 10 ** cfg.y.decimals;
  let lpValueY = 0;
  if (lp > 0n) {
    const q = await getWithdrawQuote(lp);
    lpValueY = (Number(q.xOut) / 10 ** cfg.x.decimals) * pool.midXinY + Number(q.yOut) / 10 ** cfg.y.decimals;
  }
  const freeValueY = xH * pool.midXinY + yH;
  const { dlmmValueY, freeUsdcxValueY, usdPerStx, activeBin: dlmmActiveBin, binStep: dlmmBinStep, feesUsdcx: dlmmFeesUsdcx, feesSince: dlmmFeesSince } = await dlmmPositionValueY(w, cfg.x, pool.midXinY);
  // Extra DLMM pairs (dlmm-pairs.ts). A bad DLMM_EXTRA_PAIRS is reported by the DLMM step and
  // values nothing here; the primary pair's y-token free balance is already counted above.
  let extras: string[] = [];
  try { extras = extraDlmmPairs(); } catch { /* reported by the DLMM step */ }
  const primaryPin = DLMM_POOLS.find((p) => p.key === process.env.DLMM_OBSERVE_PAIR)?.pin;
  const extra = await extraPairsValueY(w, extras, pool.midXinY, usdPerStx, primaryPin ? [`${primaryPin.yToken}::${primaryPin.yAsset}`] : []);
  const portfolioY = freeValueY + lpValueY + dlmmValueY + freeUsdcxValueY + extra.totalValueY;
  const yFraction = freeValueY > 0 ? yH / freeValueY : 0;
  return {
    midXinY: pool.midXinY,
    inv: { xBase, yBase },
    xHuman: xH,
    yHuman: yH,
    nativeStxMicro: stx.microStx,
    lpBalanceBase: lp,
    lpValueY,
    dlmmValueY,
    freeUsdcxValueY,
    usdPerStx,
    dlmmActiveBin,
    dlmmBinStep,
    dlmmFeesUsdcx,
    dlmmFeesSince,
    dlmmPairs: extra.pairs,
    extraDlmmValueY: extra.totalValueY,
    portfolioY,
    externalMid: ext?.midXinY ?? null,
    poolActive: pool.poolActive,
    xReserve: pool.xReserve,
    yReserve: pool.yReserve,
    poolFeeBps: pool.feeBps,
    market: { midXinY: pool.midXinY, yFraction, drift: yFraction - 0.5, totalY: freeValueY },
    ...(walletRead ? { walletRead } : {}),
  };
}

function refuse(why: string): boolean {
  console.log(`  ✗ refusing live trade: ${why}`);
  tickJournal.refused = why;
  return false;
}

async function broadcastResult(built: BuiltTx): Promise<boolean> {
  tickJournal.action = built.action;
  if (!built.broadcast?.txid) {
    console.log(`  ✗ broadcast failed/aborted: ${built.broadcast?.error}`);
    tickJournal.broadcastError = built.broadcast?.error;
    return false;
  }
  console.log(`  ✓ txid: ${built.broadcast.txid} — confirming…`);
  const res = await waitForTx(built.broadcast.txid);
  console.log(`  status: ${res.tx_status}${res.tx_result?.repr ? ` ${res.tx_result.repr}` : ""}`);
  tickJournal.txid = built.broadcast.txid;
  tickJournal.status = res.tx_status;
  return res.tx_status === "success";
}

async function act(
  w: Wallet,
  s: Snapshot,
  params: AgentParams,
  canTrade: boolean,
  sessionStart: number,
  intervalSec: number,
  safety: SafetyResult,
  flashCtx: { live: boolean; circuitOk: boolean; failStreak: number; failStreakLimit: number; attempts: number; maxTrades: number },
): Promise<boolean> {
  const cfg = activePool();
  const { x, y } = cfg;
  const ts = new Date().toISOString().replace("T", " ").slice(0, 19);
  console.log(`\n[${ts}] mid 1 ${x.symbol} = ${s.midXinY.toLocaleString()} ${y.symbol}`);
  console.log(
    `  free: ${s.xHuman} ${x.symbol} + ${s.yHuman} ${y.symbol} | ` +
      `LP: ${lpH(s.lpBalanceBase).toFixed(6)} (~${s.lpValueY.toFixed(2)} ${y.symbol}) | ` +
      `DLMM: ~${s.dlmmValueY.toFixed(2)} ${y.symbol}${s.dlmmFeesUsdcx != null ? ` (fees earned ${s.dlmmFeesUsdcx.toFixed(2)} USDCx)` : ""} | free-USDCx: ~${s.freeUsdcxValueY.toFixed(2)} ${y.symbol} | ` +
      (Object.keys(s.dlmmPairs).length ? `DLMM extra: ${Object.entries(s.dlmmPairs).map(([k, v]) => `${k} ~${v.valueY.toFixed(2)}`).join(", ")} ${y.symbol} | ` : "") +
      `portfolio ~${s.portfolioY.toFixed(2)} ${y.symbol}`,
  );

  // Nonce-gap / pending-tx safety (nonce-safety.ts): fails closed on ANY doubt — an unclear
  // read is treated the same as a real gap, matching the external-price fail-closed rule in
  // safety.ts. Only checked when a broadcast is actually possible (observe-mode ticks don't
  // need it); guarded so an API hiccup here can never crash a tick that would otherwise be fine.
  let nonceSafety: { safe: boolean; reason?: string } = { safe: true };
  if (canTrade) {
    try {
      nonceSafety = await checkNonceSafety(w.address);
    } catch (err) {
      nonceSafety = { safe: false, reason: `nonce check failed: ${(err as Error).message}` };
    }
  }

  // Oracle-sanity + kill-switch gate. Computed by the caller (step(), in main()) and passed
  // in, not recomputed here — the DLMM path needs the SAME result to gate its own broadcasts
  // (see the Sep 2026 external-review finding: DLMM used to skip this check entirely and was
  // gated only by the kill switch and nonce safety, not oracle divergence/drawdown/pool-paused).
  const div = safety.divergenceBps != null ? `${(safety.divergenceBps / 100).toFixed(2)}%` : "n/a";
  console.log(
    `  safety: external ${s.externalMid ? s.externalMid.toLocaleString() : "n/a"} ${y.symbol}/${x.symbol} | divergence ${div} | pool ${s.poolActive ? "active" : "PAUSED"}`,
  );

  // Divergence capture, DETECTION ONLY (see arb.ts): what the optimal pool-vs-reference
  // trade would net after pool fee, FlashStack fee, and gas. Journalled every cycle it
  // exists — the opportunity record that sizes the M2 flash-rebalance work. Runs before
  // the safety gate on purpose: large divergences trip the oracle halt, and those are
  // exactly the opportunities worth having on record.
  let arbOpp = null;
  let paperHedge: ReturnType<typeof paperPnl> | null = null;
  if (s.externalMid) {
    arbOpp = findArb(s.xReserve, s.yReserve, s.externalMid, {
      poolFeeBps: s.poolFeeBps,
      gasY: y.native ? Number(FEE_USTX) / 1e6 : 0, // gas is STX; only y-denominable when y IS STX
    });
    if (arbOpp) {
      console.log(
        `  arb: ${arbOpp.direction} ${arbOpp.amountIn.toFixed(arbOpp.direction === "buy-x" ? 2 : 8)} → ` +
          `net edge ~${arbOpp.netEdgeY.toFixed(2)} ${y.symbol} at ${(arbOpp.divergenceBps / 100).toFixed(2)}% divergence (detection only)`,
      );
      // Route C paper monitor: price the CEX-hedged round trip on this opportunity using
      // public Bybit funding. Simulated only — decides if Phase 1 (real) is ever worth it.
      const funding = await btcFundingRate8h();
      if (funding !== null) {
        paperHedge = paperPnl(arbOpp.netEdgeY, arbOpp.amountIn, funding, { poolFeeBps: s.poolFeeBps });
        console.log(
          `  hedged(paper): net ${paperHedge.netStx >= 0 ? "+" : ""}${paperHedge.netStx.toFixed(2)} ${y.symbol} ` +
            `(funding ${(funding * 3 * 365 * 100).toFixed(1)}%/yr) → ${paperHedge.clears ? "CLEARS" : "below cost"}`,
        );
      }
    }
  }

  tickJournal = {
    t: ts,
    pair: cfg.key,
    mode: canTrade ? "live" : "observe",
    mid: +s.midXinY.toFixed(4),
    ext: s.externalMid ? +s.externalMid.toFixed(4) : null,
    ...(s.chainTipHeight !== undefined ? { tip: s.chainTipHeight } : {}),
    portfolioY: +s.portfolioY.toFixed(4),
    lpValueY: +s.lpValueY.toFixed(4),
    safe: safety.safe,
    ...(safety.reasons.length ? { haltReasons: safety.reasons } : {}),
    ...(arbOpp
      ? {
          arb: {
            direction: arbOpp.direction,
            amountIn: +arbOpp.amountIn.toFixed(8),
            netEdgeY: +arbOpp.netEdgeY.toFixed(4),
            divergenceBps: Math.round(arbOpp.divergenceBps),
            ...(paperHedge ? { hedgedNetY: paperHedge.netStx, hedgedClears: paperHedge.clears } : {}),
          },
        }
      : {}),
    params: {
      targetY: params.targetYFraction,
      bandBps: params.rebalanceBandBps,
      slipBps: params.slippageBps,
      targetLp: params.targetLpFraction,
    },
  };

  // Pilot evidence trail: heartbeat + mid + inventory (see metrics.ts).
  recordSample(cfg.key, w.address, intervalSec, {
    t: ts.replace(" ", "T") + "Z",
    mid: s.midXinY,
    ext: s.externalMid,
    xBase: s.inv.xBase.toString(),
    yBase: s.inv.yBase.toString(),
    lpValueY: s.lpValueY,
    dlmmValueY: s.dlmmValueY,
    freeUsdcxValueY: s.freeUsdcxValueY || undefined,
    stxUsd: s.usdPerStx || undefined,
    dlmmActiveBin: s.dlmmActiveBin,
    dlmmBinStep: s.dlmmBinStep,
    dlmmFeesUsdcx: s.dlmmFeesUsdcx,
    ...(Object.keys(s.dlmmPairs).length ? { dlmmPairs: s.dlmmPairs } : {}),
    ...pendingReaddAmounts(),
    portfolioY: s.portfolioY,
    safe: safety.safe,
    poolX: s.xReserve,
    poolY: s.yReserve,
  }, { dlmmFeesSince: s.dlmmFeesSince });
  if (!safety.safe) {
    console.log(`  ⛔ SAFETY HALT — ${safety.reasons.join("; ")} (no trading this cycle)`);
    return false;
  }
  // A pending DLMM re-add's tokens are in this wallet and look like free XYK inventory: hold.
  const pendingHold = xykHoldReasonForPendingReadd();
  if (pendingHold) {
    console.log(`  ⏸ XYK hold: ${pendingHold}`);
    tickJournal.lpDecision = { action: "none", reason: "DLMM re-add pending" };
    return false;
  }

  const opts = {
    senderKey: w.key,
    network: "mainnet" as const,
    broadcast: true,
    slippageBps: params.slippageBps,
    feeMicroStx: FEE_USTX,
    refMidXinY: s.externalMid ?? undefined, // floors swap min-outs by the reference (C5)
  };

  // Free inventory minus the native-STX fee reserve: neither rule below may spend the gas the
  // agent needs for its next transactions (tradableInventory, agent.ts).
  // Stage 2: the XYK sizes only from its reservation share, never more than the wallet less the fee
  // reserve. In shadow mode it sizes as before. portfolioY still counts everything.
  const tradable = tradableInventory(s.inv, !!y.native, stxFeeReserveUstx(), !!x.native);
  const inv = reservationMode() === "shadow" ? tradable : xykInventory(tradable, s.xykShare ?? null);

  // 1) LP allocation (earns the pool fee) — only if enabled.
  if (params.targetLpFraction > 0) {
    const lp = decideLp(
      s.portfolioY, s.lpBalanceBase, s.lpValueY,
      inv.xBase, inv.yBase, s.midXinY, x.decimals, y.decimals, params,
    );
    if (lp.action !== "none") {
      // Exit-liquidity guard: bounded share of the pool, or no growth. See agent.ts.
      if (lp.action === "add-liquidity") {
        const addValueY = 2 * (Number(lp.xBase) / 10 ** x.decimals) * s.midXinY;
        const poolValueY = s.yReserve + s.xReserve * s.midXinY;
        if (exceedsPoolShare(s.lpValueY, addValueY, poolValueY)) {
          console.log(`  LP: skip add — pool-share cap (pool value ~${poolValueY.toFixed(0)} ${y.symbol})`);
          tickJournal.lpDecision = { action: "none", reason: "pool-share cap" };
          return false;
        }
      }
      const detail =
        lp.action === "add-liquidity"
          ? `${Number(lp.xBase) / 10 ** x.decimals} ${x.symbol} (+ paired ${y.symbol})`
          : `${lpH(lp.lpBase)} LP`;
      console.log(`  LP: ${lp.action}  ${detail}  (${lp.reason})`);
      tickJournal.lpDecision = { action: lp.action, detail, reason: lp.reason };
      if (!canTrade) { console.log("  observe mode — not executing"); return false; }
      if (!nonceSafety.safe) return refuse(nonceSafety.reason ?? "nonce check failed");
      if (w.network !== "mainnet") return refuse("not mainnet");
      const nativeNeed = FEE_USTX + (lp.action === "add-liquidity" && x.native ? lp.xBase : 0n);
      if (s.nativeStxMicro < nativeNeed) return refuse("insufficient native STX for fee");
      if (isKilled()) return refuse("kill switch engaged"); // re-checked right before the broadcast (C8)
      console.log("  → broadcasting…");
      const built =
        lp.action === "add-liquidity"
          ? await buildAddLiquidity(lp.xBase, opts)
          : await buildWithdrawLiquidity(lp.lpBase, opts);
      const ok = await broadcastResult(built);
      if (ok) {
        // Track the position's cost basis (leg quantities) so fees-net-of-IL is
        // measurable. Add: x deposited + equal-value y at execution mid (the pool pulls
        // the paired leg at that ratio). Withdraw: proportional burn of both legs.
        if (lp.action === "add-liquidity") {
          const xQty = Number(lp.xBase) / 10 ** x.decimals;
          adjustLpBasis({ kind: "add", xQty, yQty: xQty * s.midXinY, t: ts.replace(" ", "T") + "Z" });
        } else if (s.lpBalanceBase > 0n) {
          adjustLpBasis({ kind: "withdraw", fraction: Number(lp.lpBase) / Number(s.lpBalanceBase) });
        }
      }
      return ok;
    }
    console.log(`  LP: hold — ${lp.reason}`);
  }

  // Bounded band experiment (pre-pilot shakedown; OFF by default — EXPERIMENT_BAND_MODE).
  // Pins a tight rebalance band and measures its live cost, auto-reverting to the measured
  // vol band the instant a guardrail (count / cost / time) trips. Affects ONLY the rebalance
  // band — LP, safety, and allocation are untouched. See experiment.ts + docs/EXPERIMENT.md.
  const expCfg = defaultExperimentConfig();
  const exp = experimentDecision(expCfg, loadExperimentState(expCfg.statePath), params.rebalanceBandBps, new Date().toISOString());
  if (expCfg.mode) {
    saveExperimentState(expCfg.statePath, exp.state);
    tickJournal.experiment = exp.status;
    console.log(`  [experiment] ${exp.status}`);
  }
  const rbParams = exp.active ? { ...params, rebalanceBandBps: exp.bandBps } : params;

  // 2) Rebalance free inventory via swap.
  const d = decide(inv, s.midXinY, x.decimals, y.decimals, rbParams);
  tickJournal.rebalance = { action: d.action, reason: d.reason };
  if (d.action === "none") {
    console.log(`  rebalance: HOLD — ${d.reason}`);
    return false;
  }
  const tradeValueY = d.action === "swap-y-for-x" ? Number(d.amountBase) / 10 ** y.decimals : (Number(d.amountBase) / 10 ** x.decimals) * s.midXinY;
  if (!worthTrading(tradeValueY, minTradeValueY())) {
    console.log(`  rebalance: HOLD — trade worth ${tradeValueY.toFixed(4)} ${y.symbol} is below the ${minTradeValueY()} ${y.symbol} minimum (not worth its fee)`);
    tickJournal.rebalance = { action: "none", reason: "below minimum trade size" };
    return false;
  }
  const amt =
    d.action === "swap-y-for-x"
      ? `${Number(d.amountBase) / 10 ** y.decimals} ${y.symbol} → ${x.symbol}`
      : `${Number(d.amountBase) / 10 ** x.decimals} ${x.symbol} → ${y.symbol}`;
  console.log(`  rebalance: ${d.action}  ${amt}  (${d.reason})`);

  // Divergence-aware execution timing (see decideExecTiming): the band said trade; this
  // decides whether THIS cycle's price is the one to trade at. Bounded deferral only.
  const driftUrgent = Math.abs(d.metrics.drift) > (rbParams.rebalanceBandBps / 10_000) * 1.5;
  const timing = decideExecTiming(d.action, s.midXinY, s.externalMid, rebalDefer, driftUrgent);
  tickJournal.execTiming = { edgeBps: +timing.edgeBps.toFixed(1), execute: timing.execute, reason: timing.reason };
  if (!timing.execute) {
    rebalDefer++;
    console.log(`  timing: defer — ${timing.reason}`);
    return false;
  }
  console.log(`  timing: execute — ${timing.reason}`);
  rebalDefer = 0;

  if (!canTrade) { console.log("  observe mode — not executing"); return false; }
  if (!nonceSafety.safe) return refuse(nonceSafety.reason ?? "nonce check failed");
  if (w.network !== "mainnet") return refuse("not mainnet");

  // decide() already clamps d.amountBase to the direct-swap cap before it ever reaches here
  // (found 2026-10-02 while designing autonomous flash-rebalance: this means d.amountBase can
  // NEVER exceed the cap, so a refuse("over cap") check on it could never fire — the real
  // prior behavior on a large drift wasn't "refuse", it was "silently execute an undersized
  // correction every cycle"). d.uncappedAmountBase is the real pre-clamp deficit, and is what
  // decides whether a flash-rebalance — a mechanism with its own audited slippage protection,
  // sized and gated independently of the direct-swap cap — should cover the rest instead.
  const directCap = d.action === "swap-y-for-x" ? params.maxSwapYBase : params.maxSwapXBase;
  const overCap = d.uncappedAmountBase > directCap;
  if (useFlashRoute({ overCap, action: d.action, receiverAddsCapacity: FLASH_RECEIVER_ADDS_CAPACITY })) {
    // FlashStack's receiver only borrows STX to buy sBTC (swap-y-for-x) — there is no
    // sBTC-borrowing equivalent, so the opposite direction always falls through to the
    // capped direct swap below, same as before this feature existed.
    const flashLive = flashLiveGate({
      flashLiveFlag: process.env.FLASH_LIVE === "1",
      live: flashCtx.live,
      circuitOk: flashCtx.circuitOk,
      safe: safety.safe,
      flashFailStreak: flashCtx.failStreak,
      flashFailStreakLimit: flashCtx.failStreakLimit,
      flashAttempts: flashCtx.attempts,
      maxTrades: flashCtx.maxTrades,
      network: w.network,
    });
    if (flashLive) {
      try {
        const res = await flashRebalanceOnce(w, { amountStxBase: d.uncappedAmountBase, directCapStxBase: directCap }, true, (m) => console.log(m));
        tickJournal.flash = {
          attempted: !res.skipped,
          executed: res.executed,
          reason: res.reason,
          requestedStx: Number(res.requestedAmountStxBase) / 1e6,
          armedStx: Number(res.armedAmountStxBase) / 1e6,
          armTxid: res.armTxid,
          flashTxid: res.flashTxid,
        };
        return res.executed;
      } catch (err) {
        tickJournal.flash = { attempted: true, executed: false, reason: `threw: ${(err as Error).message}` };
        return false;
      }
    }
    console.log("  flash-rebalance not armed this cycle — falling back to capped direct swap");
  } else if (overCap && d.action === "swap-y-for-x") {
    console.log("  over the per-trade cap: capped direct swap now, remainder on later cycles (the current flash receiver adds no capacity over a direct swap, see FLASH_RECEIVER_ADDS_CAPACITY)");
  } else if (overCap) {
    console.log("  over cap, but no sBTC flash-loan receiver exists for this direction — capped direct swap only");
  }
  // native STX fee headroom (+ input if the input leg is native STX)
  const inputNative = d.action === "swap-y-for-x" ? y.native : x.native;
  const nativeNeed = FEE_USTX + (inputNative ? d.amountBase : 0n);
  if (s.nativeStxMicro < nativeNeed) return refuse("insufficient native STX for amount + fee");
  if (isKilled()) return refuse("kill switch engaged"); // re-checked right before the broadcast (C8)
  console.log("  → broadcasting…");
  const built =
    d.action === "swap-y-for-x"
      ? await buildSwapYForX(d.amountBase, opts)
      : await buildSwapXForY(d.amountBase, opts);
  const ok = await broadcastResult(built);
  if (ok && exp.active) {
    // Attribute this rebalance's swap fee (pool fee on the input notional) to the experiment
    // budget and persist immediately, so a VPS restart can't lose the count/cost.
    const feeStx =
      d.action === "swap-y-for-x"
        ? (Number(d.amountBase) / 10 ** y.decimals) * 0.005
        : (Number(d.amountBase) / 10 ** x.decimals) * s.midXinY * 0.005;
    saveExperimentState(expCfg.statePath, recordRebalance(exp.state, feeStx));
    tickJournal.rebalanceExecuted = { feeStx: +feeStx.toFixed(6) };
  }
  return ok;
}

function printTune(p: TunedParams) {
  console.log(
    `  [AI] regime=${p.regime} → band=${p.rebalanceBandBps}bps, targetY=${p.targetYFraction}, slip=${p.slippageBps}bps` +
      (p.rationale ? `\n       ${p.rationale}` : ""),
  );
}

/**
 * Replace the AI's qualitative band with one measured from realised volatility.
 *
 * Rebalancing pays the pool fee, so the band is a fee budget and belongs in units of
 * volatility (see bandBpsFromVol). The LLM's regime call was a proxy for exactly this;
 * where there is enough history to measure sigma, the measurement wins and the LLM's band
 * stays advisory. Every other AI-proposed parameter is untouched.
 *
 * Returns the params to use plus what happened, so the caller can log both bands side by
 * side — the comparison is the evidence that the deterministic core, not the model, is in
 * control of risk.
 */
function applyVolBand(params: AgentParams): { params: AgentParams; sigmaDaily: number | null; bandBps: number } {
  const history = loadHistory().map((s) => ({ t: s.t, mid: s.mid, lpValueY: s.lpValueY }));
  const sigmaDaily = realizedVolDaily(history);
  if (sigmaDaily === null) return { params, sigmaDaily: null, bandBps: params.rebalanceBandBps };
  const bandBps = bandBpsFromVol(sigmaDaily);
  return { params: { ...params, rebalanceBandBps: bandBps }, sigmaDaily, bandBps };
}

// dlmmSigmaDaily() now lives in dlmm-recenter-exec.ts, shared with the manual CLI — see its
// doc comment there for why (2026-10-05: the CLI's lack of an equivalent is what let a manual
// recenter open a position too narrow for the agent's own vol-scaled trigger to act on).

// Regime-aware defensive allocation (allocation.ts). Gated OFF by default — the pilot runs
// the declared static 50/50 — so this only alters targetY/targetLp when ALLOCATION_MODE=
// adaptive. The AI regime call may tighten risk but never loosen it.
function applyAllocation(
  params: AgentParams,
  sigmaDaily: number | null,
  portfolioY: number,
  aiRegime?: Regime | null,
): { params: AgentParams; regime: Regime; reason: string } {
  const alloc = decideAllocation(
    { sigmaDaily, drawdownFrac: currentDrawdown(portfolioY) },
    defaultAllocationParams(),
    aiRegime,
  );
  return {
    params: { ...params, targetYFraction: alloc.targetYFraction, targetLpFraction: alloc.targetLpFraction },
    regime: alloc.regime,
    reason: alloc.reason,
  };
}

// The STX price recorded in the telemetry sample nearest to `t` (0 if none): used once, to give a
// baseline saved before it carried a USD value the price of its own time.
function stxUsdNear(t: string): number {
  const at = Date.parse(t);
  let best = 0, bestGap = Infinity;
  for (const s of loadHistory()) {
    if (!((s.stxUsd ?? 0) > 0)) continue;
    const gap = Math.abs(Date.parse(s.t) - at);
    if (gap < bestGap) { bestGap = gap; best = s.stxUsd as number; }
  }
  return bestGap <= 6 * 3600_000 ? best : 0; // within 6 hours, or not at all
}

export async function main() {
  const f = flags();
  const live = f.live && f.yesMainnet;
  const cfg = activePool();
  console.log(
    `=== DeepStack agent [${cfg.poolSymbol}] — ${live ? "LIVE (executes real txs)" : "OBSERVE (no broadcasting)"} ===`,
  );
  const w = await getWallet();
  console.log(`network: ${w.network} | address: ${w.address}`);
  if (f.live && !f.yesMainnet) console.log("note: --live needs --yes-mainnet; running observe-only.");

  let params: AgentParams = defaultParams();
  if (params.targetLpFraction > 0)
    console.log(`LP enabled: target ${(params.targetLpFraction * 100).toFixed(0)}% of portfolio`);

  // Lifetime XYK trade count behind --max-trades, persisted (risk-state.ts, C1 / DSA-07): a
  // restart used to start it at 0 and re-arm the whole budget. Unreadable file = budget
  // exhausted (observe-only). Operator reset: delete journal/xyk-trades.json.
  const xykLoad = loadXykTrades();
  let { trades } = xykLoad;
  // Sep 21 2026: a bad min-dlp guard made every DLMM add abort, and nothing stopped the agent
  // retrying it every cycle — 15 failed broadcasts over ~7 hours before a human noticed and
  // killed it by hand. Root cause is now fixed (see dlmm-recenter-exec.ts's per-bin min-dlp),
  // but this is the backstop: after DLMM_FAIL_STREAK_LIMIT consecutive failed LIVE attempts,
  // stop trying until a human clears it — deliberately NOT auto-clearing on its own like the
  // cycle-failure circuit breaker, since a repeatedly-aborting DLMM add is a real "something
  // is still wrong" signal, not a transient API blip.
  //
  // Both counters below are persisted to disk via dlmm-failstreak-state.ts (found via
  // external review, 2026-09): they used to live only in process-local variables, so ANY
  // restart cleared them — attended or not. For dlmmFailStreak that silently re-arms a stop
  // whose whole point is that nobody has actually looked at the problem yet (and re-enables
  // dlmmLiveGate()'s broadcasts); for dlmmRecenters it let the lifetime --max-trades ceiling
  // be exceeded just by restarting. A human clears dlmmFailStreak explicitly by deleting (or
  // editing) the state file — an ordinary restart no longer clears either counter. The
  // transition rules themselves (nextDlmmCounters, agent.ts) are unit-tested separately.
  const dlmmLoad = loadDlmmCounters();
  let { failStreak: dlmmFailStreak, recenters: dlmmRecenters } = dlmmLoad;
  const DLMM_FAIL_STREAK_LIMIT = Math.max(1, Number(process.env.DLMM_FAIL_STREAK_LIMIT ?? 2));
  // Same restart-survival discipline for the autonomous flash-rebalance path (OFF by default
  // via FLASH_LIVE) — a drift correction too large for the direct-swap cap uses FlashStack's
  // flash loan instead of a plain swap, gated by flashLiveGate() exactly like DLMM's gate.
  const flashLoad = loadFlashCounters();
  let { failStreak: flashFailStreak, attempts: flashAttempts } = flashLoad;
  const FLASH_FAIL_STREAK_LIMIT = Math.max(1, Number(process.env.FLASH_FAIL_STREAK_LIMIT ?? 2));
  let i = 0;
  // Drawdown baseline for the 15% halt, persisted (risk-state.ts, C1 / DSA-07): a restart used to
  // re-baseline at the current, possibly post-loss, value. Taken once, at the first successful
  // read with no baseline file; kept across restarts and across recorded key rotations; owner
  // withdrawals recorded after sessionStartT are added back below. An unreadable file, or one
  // for another pair / an unrelated wallet, is NOT replaced: every cycle halts (baselineProblem)
  // until a human inspects it. Operator reset: delete journal/drawdown-baseline.json.
  let sessionStart = 0;
  let sessionStartT = ""; // when sessionStart was read: withdrawals after it are added back
  let sessionStartUsd: number | undefined; // the baseline in USD, when known (drawdownInputs)
  let baselineProblem: string | null = null;
  const storedBaseline = loadDrawdownBaseline();
  if (storedBaseline.kind === "corrupt") {
    baselineProblem = `unreadable (${storedBaseline.why})`;
  } else if (storedBaseline.kind === "ok") {
    const b = storedBaseline.baseline;
    baselineProblem = baselineMismatch(b, cfg.key, w.address, loadWalletMigrations());
    if (baselineProblem === null) {
      sessionStart = b.portfolioY;
      sessionStartUsd = b.portfolioUsd;
      sessionStartT = b.t;
      if (b.wallet !== w.address) saveDrawdownBaseline({ ...b, wallet: w.address }); // followed a recorded rotation
      console.log(`drawdown baseline: ${b.portfolioY} ${cfg.y.symbol} since ${b.t} (persisted)`);
    }
  }
  // State files that fail closed and need a human to clear them. Unlike an ordinary safety halt
  // (which clears itself when the condition passes), these never clear on their own, so every
  // cycle journals "risk-state-unreadable" and pings the healthcheck "fail" until they are fixed.
  const riskStateProblems = [
    ...(xykLoad.corrupt ? ["XYK trade count unreadable (budget treated as exhausted)"] : []),
    ...(baselineProblem ? [`drawdown baseline unusable: ${baselineProblem}`] : []),
    ...(dlmmLoad.corrupt ? ["DLMM fail-streak state unreadable (treated as tripped)"] : []),
    ...(flashLoad.corrupt ? ["flash fail-streak state unreadable (treated as tripped)"] : []),
  ];
  if (baselineProblem) console.error(`⛔ DRAWDOWN BASELINE UNUSABLE — ${baselineProblem}. All trading halts until a human inspects and deletes ${drawdownBaselinePath()}.`);
  // Forward reference: the supervisor is created after step() below (it wraps step itself),
  // but step's own circuit-breaker check needs its live streak. Assigned once, right after
  // creation, before runStep() ever calls step() — closures capture the variable, not its
  // value at definition time, so this is safe despite the apparent ordering.
  let supervisorRef: Supervisor | undefined;
  // Consecutive cycle failures at/above this freeze new trading (same number Bitflow's public
  // MM bot defaults MAX_CONSECUTIVE_API_ERRORS to) — a sustained outage, not the odd blip
  // supervise.ts already tolerates by design. Resets the moment any cycle succeeds.
  const CIRCUIT_BREAKER_THRESHOLD = Math.max(1, Number(process.env.MAX_CONSECUTIVE_FAILURES ?? 5));
  // Safety-event alerts (alerts.ts, roadmap D1). KILL is deliberate: it alerts only once it has been
  // on this long. A halt that clears on its own (divergence, no price reference, pool paused) alerts
  // once it has lasted this many cycles; a drawdown halt alerts at once.
  const KILL_ALERT_HOURS = envPositive("KILL_ALERT_HOURS", 24);
  const HALT_ALERT_CYCLES = envPositive("HALT_ALERT_CYCLES", 4);
  const DISK_MIN_FREE_MB = envPositive("DISK_MIN_FREE_MB", 500);
  let haltStreak = 0; // consecutive cycles with a self-clearing safety halt
  let tradeCapAlerted = false; // the --max-trades alert fires once per process
  const step = async () => {
    // Set when a DLMM broadcast fails this tick — read by the healthcheck ping below.
    // DLMM's own try/catch deliberately swallows its errors so a bad DLMM cycle never
    // crashes an otherwise-good XYK tick (and so never trips the cycle-level circuit
    // breaker, which would wrongly freeze XYK trading too), but that meant a DLMM
    // failure had NO alerting path at all before this — see the fail-streak comment
    // below for the incident this class of gap already caused once (found via
    // external review, 2026-09).
    let dlmmFailedThisTick = false;
    // Same role as dlmmFailedThisTick, for the autonomous flash-rebalance path below.
    let flashFailedThisTick = false;
    let reservationAlertThisTick = false; // an unreadable claim file, or an over-claim not explained by our own last transaction
    let readAlertThisTick = false; // a wallet read that fails read-consistency.ts
    let readInconsistentReason: string | null = null; // its reason, for the cycle's read-inconsistent alert
    // Every chain read in the snapshot at one block (rpc.ts atChainTip, review R105-1): on
    // 2026-11-21 reads from two heights valued the DLMM position as empty and the halt fired.
    const snap: Snapshot = await atChainTip(async (tip) => ({ ...(await readMarket(w)), chainTipHeight: tip.height }));
    const reservation = reservationCycle(snap);
    snap.xykShare = reservation.share;
    if (reservation.alert) reservationAlertThisTick = true;
    let ownTxThisCycle = false;
    if (sessionStart === 0 && baselineProblem === null && snap.portfolioY > 0) {
      sessionStart = snap.portfolioY;
      sessionStartT = new Date().toISOString();
      sessionStartUsd = snap.usdPerStx > 0 ? snap.portfolioY * snap.usdPerStx : undefined;
      saveDrawdownBaseline({ portfolioY: sessionStart, t: sessionStartT, pair: cfg.key, wallet: w.address, ...(sessionStartUsd ? { portfolioUsd: sessionStartUsd } : {}) });
      // Audit trail (assessment R3-1): a missing baseline file looks exactly like a fresh install,
      // so deleting it (the documented reset) or losing journal/ re-baselines the 15% halt at the
      // current value. Every new baseline is therefore journalled and pinged, so a reset is
      // never silent and always has a timestamped record next to the agent's other events.
      console.error(`⚠ NEW DRAWDOWN BASELINE: ${sessionStart} ${cfg.y.symbol}${sessionStartUsd ? ` (${sessionStartUsd.toFixed(2)} USD)` : ""} for ${w.address} (${cfg.key}). If this is not a fresh install, the previous baseline was reset.`);
      appendJournal({ t: sessionStartT, type: "drawdown-baseline-set", portfolioY: sessionStart, ...(sessionStartUsd ? { portfolioUsd: sessionStartUsd } : {}), pair: cfg.key, wallet: w.address });
    } else if (sessionStart > 0 && sessionStartUsd === undefined && baselineProblem === null) {
      // A baseline saved before it carried a USD value: give it one from the STX price recorded
      // nearest its own time, so the starting point is kept (not re-taken after any loss).
      const usd = stxUsdNear(sessionStartT);
      if (usd > 0) {
        sessionStartUsd = sessionStart * usd;
        const stored = loadDrawdownBaseline();
        if (stored.kind === "ok") saveDrawdownBaseline({ ...stored.baseline, portfolioUsd: sessionStartUsd });
        console.log(`drawdown baseline: ${sessionStartUsd.toFixed(2)} USD (from ${sessionStart.toFixed(2)} ${cfg.y.symbol} at that time's STX price)`);
        appendJournal({ t: new Date().toISOString(), type: "drawdown-baseline-usd", portfolioY: sessionStart, portfolioUsd: sessionStartUsd, since: sessionStartT });
      }
    }
    if (i % f.tuneEvery === 0) {
      const tuned = await tuneParams(snap.market, defaultParams());
      printTune(tuned);
      // Measured volatility overrides the AI's band where history allows; the model's
      // other proposals stand. Deterministic risk control, model-assisted parameters.
      const vol = applyVolBand(tuned);
      params = vol.params;
      if (vol.sigmaDaily === null) {
        console.log(`  [vol] no mid history yet → band=${vol.bandBps}bps (AI advisory, in force)`);
      } else {
        console.log(
          `  [vol] realised ${(vol.sigmaDaily * 100).toFixed(2)}%/day → band=${vol.bandBps}bps (measured, in force)` +
            (vol.bandBps !== tuned.rebalanceBandBps ? ` — overrides AI's ${tuned.rebalanceBandBps}bps` : ""),
        );
      }
      // Regime-aware defensive allocation. The AI's regime word informs risk appetite but
      // can only TIGHTEN it (map risk-off language → defensive); measured vol + drawdown are
      // the deterministic floor. Gated OFF by default, so the pilot's 50/50 is untouched.
      const aiRegime: Regime | null = /volat|stress|bear|risk-?off|turbul/i.test(tuned.regime ?? "")
        ? "defensive"
        : /elevat|chop|caution/i.test(tuned.regime ?? "")
          ? "elevated"
          : null;
      const alloc = applyAllocation(params, vol.sigmaDaily, snap.portfolioY, aiRegime);
      params = alloc.params;
      lastRegime = alloc.regime; // feeds the per-cycle haven-readiness check
      if (defaultAllocationParams().enabled) {
        console.log(`  [alloc] ${alloc.regime} → targetY=${params.targetYFraction} LP=${params.targetLpFraction} (${alloc.reason})`);
      }

      // Evidence that the AI tuning layer is active: regime + rationale + params set.
      appendJournal({
        t: new Date().toISOString(),
        type: "tune",
        regime: tuned.regime,
        rationale: tuned.rationale,
        set: { targetY: params.targetYFraction, bandBps: tuned.rebalanceBandBps, slipBps: tuned.slippageBps, targetLp: params.targetLpFraction },
        allocation: { mode: defaultAllocationParams().enabled ? "adaptive" : "static", regime: alloc.regime, reason: alloc.reason },
        measured: { sigmaDaily: vol.sigmaDaily, bandBps: vol.bandBps, source: vol.sigmaDaily === null ? "ai" : "vol" },
      });
    }
    i++;
    const failStreak = supervisorRef?.consecutiveFailures() ?? 0;
    if (failStreak >= CIRCUIT_BREAKER_THRESHOLD) {
      console.log(`  ⛔ CIRCUIT BREAKER — ${failStreak} consecutive cycle failures ≥ ${CIRCUIT_BREAKER_THRESHOLD} — freezing all new trading until one succeeds`);
    }
    const circuitOk = failStreak < CIRCUIT_BREAKER_THRESHOLD;
    // Oracle-sanity + kill-switch gate. Computed once here (not inside act()) so the DLMM
    // path below can gate on the SAME result — previously DLMM only checked the kill switch
    // and nonce safety, not oracle divergence/drawdown/pool-paused, so it could keep trading
    // through conditions that would have halted the XYK leg. Found by external review, Sep 2026.
    const safety = assessSafety(
      {
        poolMid: snap.midXinY,
        externalMid: snap.externalMid,
        poolActive: snap.poolActive,
        // An owner withdrawal since the session started is not a loss (capital-flow-cli.ts).
        // Compared in USD when the baseline has a USD value (drawdownInputs): in STX terms an STX
        // rally alone read as a loss on capital that is mostly sBTC and USDCx.
        ...(() => {
          const flows = loadCapitalFlows();
          const d = drawdownInputs({ portfolioY: sessionStart, portfolioUsd: sessionStartUsd }, snap.portfolioY, withdrawnStx(flows, sessionStartT, null), snap.usdPerStx,
            { stxOnlyY: withdrawnStx(flows, sessionStartT, null, { stxOnly: true }), usd: withdrawnUsd(flows, sessionStartT, null) });
          return { portfolioStx: d.now, sessionStartStx: d.start };
        })(),
      },
      defaultSafetyParams(),
    );
    if (baselineProblem) {
      safety.safe = false;
      safety.reasons.push(`drawdown baseline unusable: ${baselineProblem} (delete the file to re-baseline)`);
    }
    const tradesAtStart = trades; // the cap alert is about this cycle being blocked, not the trade that reached it
    // A balance can only fall through a transaction this wallet signed (read-consistency.ts). If it
    // fell with no such transaction, the read is wrong: no XYK or DLMM write acts on it this cycle.
    if (snap.walletRead) {
      const readProblem = readInconsistency(lastWalletRead, snap.walletRead);
      if (readProblem) {
        safety.safe = false;
        safety.reasons.push(`wallet read inconsistent: ${readProblem}`);
        readAlertThisTick = true;
        readInconsistentReason = readProblem;
        appendJournal({ t: new Date().toISOString(), type: "read-inconsistent", reason: readProblem, chainTipHeight: snap.chainTipHeight });
      } else {
        lastWalletRead = snap.walletRead;
      }
    }
    try {
      const flashCtx = { live, circuitOk, failStreak: flashFailStreak, failStreakLimit: FLASH_FAIL_STREAK_LIMIT, attempts: flashAttempts, maxTrades: f.maxTrades };
      if (await act(w, snap, params, xykLiveGate({ live, circuitOk, trades, maxTrades: f.maxTrades }), sessionStart, f.interval, safety, flashCtx)) {
        ownTxThisCycle = true;
        trades++;
        saveXykTrades(trades);
      }
      const flash = tickJournal.flash as { attempted?: boolean; executed?: boolean } | undefined;
      if (flash?.attempted) {
        ({ failStreak: flashFailStreak, attempts: flashAttempts } = nextFlashCounters(
          { failStreak: flashFailStreak, attempts: flashAttempts },
          { executed: !!flash.executed, attempted: true },
        ));
        saveFlashCounters({ failStreak: flashFailStreak, attempts: flashAttempts });
        if (!flash.executed) flashFailedThisTick = true;
      }
    } finally {
      if (riskStateProblems.length) Object.assign(tickJournal, { alert: "risk-state-unreadable", riskStateProblems });
      appendJournal(tickJournal); // one journal line per tick, whatever happened
      // Cross-pool spread observations (read-only) — the dataset that decides whether
      // atomic cross-venue arb is worth building. See crosspool.ts.
      const xp = await scanCrossPools();
      if (xp.length) appendJournal({ t: new Date().toISOString(), type: "xpool", pools: xp });
      // stSTX cross-pool gap (read-only, on-chain quotes). The Bitflow ticker reports
      // price=0 for these pools, so scanCrossPools cannot see them; this quotes the atomic
      // round trip both directions instead. The series is the deploy/no-deploy evidence for
      // the stSTX arb receiver (ststx-gap.ts). Guarded on its own — an addition to a live
      // pilot must never turn a good trading cycle into a logged failure/alert.
      try {
        const gap = await scanStstxGap();
        if (gap.length) appendJournal({ t: new Date().toISOString(), type: "ststx", obs: gap });
      } catch (e) {
        appendJournal({ t: new Date().toISOString(), type: "ststx", error: (e as Error).message });
      }
      // DLMM recenter — OBSERVE by default, EXECUTE only when DLMM_LIVE=1 AND the agent is live
      // AND within a per-run recenter budget. Opt-in via DLMM_OBSERVE_PAIR (unset = no DLMM;
      // current pilot behaviour untouched). Own try/catch: a DLMM failure must never turn a good
      // XYK tick into a logged failure/alert. Shares one execution path with the CLI
      // (dlmm-recenter-exec). DLMM_HALF_WIDTH is now only the fallback/floor: dlmmSigmaDaily()
      // gives recenterOnce the DLMM pair's own vol series, so each NEW range widens
      // automatically in a trending/volatile market instead of thrashing a fixed ±N band (see
      // dlmm-recenter-exec.ts's RecenterConfig). The recenter TRIGGER is not that number: it is
      // the live position's own edges (decideRecenter, fixed 2026-10-07).
      const dlmmPair = process.env.DLMM_OBSERVE_PAIR;
      if (dlmmPair) {
        let dlmmLive = false; // hoisted so the catch block below can still count a thrown add
        try {
          const halfWidth = Math.max(1, Math.min(50, Number(process.env.DLMM_HALF_WIDTH ?? 3)));
          const targetUsd = Number(process.env.DLMM_TARGET_USD ?? 40);
          if (dlmmFailStreak >= DLMM_FAIL_STREAK_LIMIT) {
            console.log(`  [dlmm ${dlmmPair}] ⛔ ${dlmmFailStreak} consecutive failed adds ≥ ${DLMM_FAIL_STREAK_LIMIT} — DLMM broadcasts stopped until manually reset`);
          }
          if (process.env.DLMM_LIVE === "1" && live && !safety.safe) {
            console.log(`  [dlmm ${dlmmPair}] ⛔ SAFETY HALT — ${safety.reasons.join("; ")} (no DLMM broadcast this cycle)`);
          }
          dlmmLive = dlmmLiveGate({
            dlmmLiveFlag: process.env.DLMM_LIVE === "1",
            live,
            circuitOk,
            safe: safety.safe,
            dlmmFailStreak,
            dlmmFailStreakLimit: DLMM_FAIL_STREAK_LIMIT,
            dlmmRecenters,
            maxTrades: f.maxTrades,
            network: w.network,
          });
          const { sigmaDaily, source: volSource } = dlmmVol();
          const pinned = pinnedHalfWidth();
          const res = await recenterOnce(w, { pair: dlmmPair, halfWidth, targetUsd, sigmaDaily }, dlmmLive, (m) => console.log(m));
          // A real attempt is dlmmLive with a decision that wasn't "hold" and wasn't a
          // deliberate pre-broadcast skip (kill switch / nonce gate — see RecenterResult.skipped).
          const attempted = dlmmLive && res.action !== "hold" && !res.skipped;
          ({ failStreak: dlmmFailStreak, recenters: dlmmRecenters } = nextDlmmCounters(
            { failStreak: dlmmFailStreak, recenters: dlmmRecenters },
            { executed: res.executed, attempted },
          ));
          if (!res.executed && attempted) dlmmFailedThisTick = true;
          if (attempted) ownTxThisCycle = true;
          // A pending re-add that couldn't finish: alert (health check) without counting a failed add.
          if (res.alert) dlmmFailedThisTick = true;
          if (attempted) saveDlmmCounters({ failStreak: dlmmFailStreak, recenters: dlmmRecenters });
          // After our own confirmed add, point the valuation's reuse cache at the new position, so a
          // stale or failed read next cycle can't reuse the pending period's 0 (dlmm-value-guard.ts).
          if (res.executed && (res.action === "recenter" || res.action === "open")) {
            const [xd, yd] = PENDING_DECIMALS[dlmmPair] ?? [NaN, NaN];
            const c = cacheAfterDeposit(loadDeposit(), xd, yd, snap.midXinY, lastUsdPerStx, lastFreeUsdcxValueY);
            if (c) ({ dlmmValueY: lastDlmmValueY, freeUsdcxValueY: lastFreeUsdcxValueY } = c);
          }
          appendJournal({ t: new Date().toISOString(), type: dlmmLive ? "dlmm-recenter" : "dlmm-observe", pair: dlmmPair, sigmaDaily, volSource, dlmmFailStreak, ...res });
          console.log(`  [dlmm ${dlmmPair}] active ${res.activeBin} | pos ${res.posLo !== null ? `[${res.posLo}..${res.posHi}]` : "none"} | ±${res.halfWidth}${pinned !== null ? " (pinned)" : ""}${sigmaDaily ? ` (vol ${(sigmaDaily * 100).toFixed(2)}%/day, ${volSource})` : " (fallback)"} → ${res.action}${res.executed ? " ✓executed" : dlmmLive ? "" : " (observe)"}`);
        } catch (e) {
          // a thrown add (e.g. sizing/network) is still a real failed attempt
          if (dlmmLive) {
            ({ failStreak: dlmmFailStreak, recenters: dlmmRecenters } = nextDlmmCounters(
              { failStreak: dlmmFailStreak, recenters: dlmmRecenters },
              { executed: false, attempted: true },
            ));
            dlmmFailedThisTick = true;
            saveDlmmCounters({ failStreak: dlmmFailStreak, recenters: dlmmRecenters });
          }
          appendJournal({ t: new Date().toISOString(), type: "dlmm-observe", error: (e as Error).message, dlmmFailStreak });
        }
      }
      // Extra DLMM pairs (dlmm-pairs.ts): the same recenter path, each pair with its own counters,
      // pending re-add, deposit record, basis and settings (<NAME>__<PAIR>). Broadcasts only with
      // DLMM_LIVE=1 AND DLMM_EXTRA_LIVE=1, never without the pair's own DLMM_TARGET_USD__<PAIR>,
      // and never opens a position (recenterOnce holds an extra pair with no position).
      let extraPairs: string[] = [];
      try {
        extraPairs = extraDlmmPairs();
      } catch (e) {
        console.log(`  [dlmm] ⛔ ${(e as Error).message} — extra pairs skipped`);
        appendJournal({ t: new Date().toISOString(), type: "dlmm-observe", error: (e as Error).message });
        dlmmFailedThisTick = true;
      }
      for (const pair of extraPairs) {
        const statePath = dlmmFailstreakStatePath(pair);
        let { failStreak: pFail, recenters: pRecenters } = loadDlmmCounters(statePath);
        let pLive = false;
        try {
          const targetUsd = Number(pairSetting("DLMM_TARGET_USD", pair) ?? NaN);
          const halfWidth = Math.max(1, Math.min(50, Number(pairSetting("DLMM_HALF_WIDTH", pair) ?? 3)));
          if (!(targetUsd > 0)) console.log(`  [dlmm ${pair}] no DLMM_TARGET_USD__${pair.toUpperCase().replace(/-/g, "_")} set — observe only`);
          if (pFail >= DLMM_FAIL_STREAK_LIMIT) console.log(`  [dlmm ${pair}] ⛔ ${pFail} consecutive failed adds ≥ ${DLMM_FAIL_STREAK_LIMIT} — broadcasts stopped until manually reset (${statePath})`);
          pLive = targetUsd > 0 && extraPairsLive() && dlmmLiveGate({
            dlmmLiveFlag: true,
            live,
            circuitOk,
            safe: safety.safe,
            dlmmFailStreak: pFail,
            dlmmFailStreakLimit: DLMM_FAIL_STREAK_LIMIT,
            dlmmRecenters: pRecenters,
            maxTrades: f.maxTrades,
            network: w.network,
          });
          const { sigmaDaily, source: volSource } = dlmmVol(pair);
          const pinned = pinnedHalfWidth(pair);
          const res = await recenterOnce(w, { pair, halfWidth, targetUsd: targetUsd > 0 ? targetUsd : 1, sigmaDaily }, pLive, (m) => console.log(m));
          const attempted = pLive && res.action !== "hold" && !res.skipped;
          ({ failStreak: pFail, recenters: pRecenters } = nextDlmmCounters({ failStreak: pFail, recenters: pRecenters }, { executed: res.executed, attempted }));
          if ((!res.executed && attempted) || res.alert) dlmmFailedThisTick = true;
          if (attempted) saveDlmmCounters({ failStreak: pFail, recenters: pRecenters }, statePath);
          appendJournal({ t: new Date().toISOString(), type: pLive ? "dlmm-recenter" : "dlmm-observe", pair, sigmaDaily, volSource, dlmmFailStreak: pFail, ...res });
          console.log(`  [dlmm ${pair}] active ${res.activeBin} | pos ${res.posLo !== null ? `[${res.posLo}..${res.posHi}]` : "none"} | ±${res.halfWidth}${pinned !== null ? " (pinned)" : ""}${sigmaDaily ? ` (vol ${(sigmaDaily * 100).toFixed(2)}%/day, ${volSource})` : " (fallback)"} → ${res.action}${res.executed ? " ✓executed" : pLive ? "" : " (observe)"}`);
        } catch (e) {
          if (pLive) {
            ({ failStreak: pFail, recenters: pRecenters } = nextDlmmCounters({ failStreak: pFail, recenters: pRecenters }, { executed: false, attempted: true }));
            dlmmFailedThisTick = true;
            saveDlmmCounters({ failStreak: pFail, recenters: pRecenters }, statePath);
          }
          appendJournal({ t: new Date().toISOString(), type: "dlmm-observe", pair, error: (e as Error).message, dlmmFailStreak: pFail });
        }
      }
      // Haven rotation (haven.ts): the full stablecoin capital-preservation reflex. Armed
      // but DORMANT — decides what it would do and whether a USDCx route is deep enough to
      // act, using the pools just scanned. Journalled so the day a real USDCx pool launches
      // is on the record; never executes until a route is ready (none today).
      const haven = decideHaven(lastRegime, xp.map((o) => ({ pool: o.pool, liqUsd: o.liqUsd })), defaultHavenParams());
      appendJournal({ t: new Date().toISOString(), type: "haven", ...haven });
      // Capital-preservation mode (trend.ts, docs/CAPITAL_PRESERVATION_DESIGN.md): OBSERVE ONLY.
      // Once a day, at a randomised minute, it logs what the trend rule would do, the exit capacity
      // a risk-off switch would have had, and the peg checks. There is no live path: TREND_MODE=live
      // is refused here, and TREND_MODE=off skips it. Its own try/catch, like the reads above: an
      // observe-only addition never turns a trading cycle into a failure, and its alerts are logged,
      // not sent to the health check.
      const trendMode = process.env.TREND_MODE ?? "observe";
      if (trendMode !== "off") {
        try {
          if (trendMode !== "observe") console.warn(`  [trend] TREND_MODE=${trendMode} is not built; running observe only`);
          const capitalUsd = lastDlmmValueY > 0 && lastUsdPerStx > 0 ? lastDlmmValueY * lastUsdPerStx : null;
          const tr = await trendObserveStep({ capitalUsd, owner: w.address });
          if (tr.ran && tr.record) {
            appendJournal({ t: new Date().toISOString(), ...tr.record });
            const r = tr.record as any;
            console.log(`  [trend] ${r.from ?? "?"} → ${r.action}: ${r.reason}${r.exitCapacity?.usd !== undefined ? ` | exit capacity ~$${r.exitCapacity.usd} at ${r.exitCapacity.minOutBps}bps min-out` : ""} (observe)`);
          }
          if (tr.alert) console.warn(`  ⚠ [trend] ${tr.alert}`);
        } catch (e) {
          appendJournal({ t: new Date().toISOString(), type: "trend-observe", error: (e as Error).message });
        }
      }
      // Pilot telemetry → public dashboard (gist mirror). Its own result now feeds the
      // dead-man's switch below (issue #1, external review) — previously a publish failure
      // was only a console.warn, never reaching alerting even as failStreak climbed. Gated
      // on isPublishConfigured() so an environment that simply doesn't set gist credentials
      // (dryrun, dev) isn't treated as "failing" every cycle — only a configured publisher
      // that actually can't reach GitHub counts.
      const publishOk = await publishMetrics();
      const publishFailed = isPublishConfigured() && !publishOk;
      // Dead-man's switch: silence = alert. Also the DLMM and flash-rebalance alerting paths
      // (issue found via external review, 2026-09, for DLMM — the flash-rebalance path
      // reuses the exact same mechanism rather than inventing a second one): a "fail" ping on
      // the FIRST broadcast failure, not just after the fail-streak limit stops broadcasting.
      // The 2026-09-21 incident ran 15 failed transactions over ~7 hours before a human
      // noticed from logs alone; the 2026-09-11 isolated abort ten days earlier had the same
      // root cause and would have surfaced here too, had this existed then. A good XYK cycle
      // still pings "ok" even when DLMM, flash, or publish fails — a signal to look, not a
      // claim the whole tick failed.
      // RPC budget (D2, rpc-budget.ts): measured here, after the cycle's reads, broadcasts and
      // DLMM steps, so the count covers the whole burst. Attention, not a gate — trading already
      // happened; the alert exists so rate-limit pressure is seen before reads start failing.
      const rpc = rpcUsage();
      const rpcAlert = budgetStatus(rpc, rpcBudgetPerMin(), rpcBudgetAlertPct());
      if (rpcAlert) {
        console.warn(`  ⚠ [rpc-budget] ${rpcAlert}`);
        appendJournal({ t: new Date().toISOString(), type: "rpc-budget", reason: rpcAlert, requests: rpc.requests, rateLimited: rpc.rateLimited });
      }
      ownTxLastCycle = ownTxThisCycle;
      // Safety events of this cycle (alerts.ts, roadmap D1): the one ping below carries them as its
      // body, and any "fail" event makes it a /fail ping. The first five are the alerts that existed
      // before (DLMM, flash, publish, reservation, risk state), now with a reason attached.
      haltStreak = safety.reasons.some((r) => !/kill-switch|drawdown|baseline unusable|wallet read inconsistent/i.test(r)) ? haltStreak + 1 : 0;
      const fail = (kind: string, detail: string): SafetyEvent => ({ kind, severity: "fail", detail });
      const events = [
        dlmmFailedThisTick ? fail("dlmm", "a live DLMM attempt failed, or a pending re-add could not finish (see the journal)") : null,
        flashFailedThisTick ? fail("flash", "a flash rebalance was attempted and did not execute (see the journal)") : null,
        publishFailed ? fail("publish", "the telemetry gist could not be updated") : null,
        reservationAlertThisTick ? fail("reservation", reservation.alert ?? "reservation claim problem") : null,
        readAlertThisTick ? fail("read-inconsistent", readInconsistentReason ?? "a wallet read failed the read-consistency check (see the journal)") : null,
        ...riskStateProblems.map((p) => fail("risk-state", p)),
        failStreak >= CIRCUIT_BREAKER_THRESHOLD
          ? ({ kind: "circuit-breaker", severity: "info", detail: `${failStreak} failed cycles before this one froze trading this cycle; this one completed, so it resets` } as SafetyEvent)
          : null,
        ...haltEvents(safety.reasons, haltStreak, HALT_ALERT_CYCLES),
        killEvent(killedSinceMs(), Date.now(), KILL_ALERT_HOURS),
        xykAbortEvent(tickJournal),
        tradeCapEvent(live, tradesAtStart, f.maxTrades, tradeCapAlerted),
        feeReserveEvent(snap.nativeStxMicro, stxFeeReserveUstx()),
        diskEvent(freeBytes(process.env.JOURNAL_DIR ?? "journal"), DISK_MIN_FREE_MB),
        journalEvent(takeJournalWriteFailures()),
        rpcAlert ? fail("rpc-budget", rpcAlert) : null,
      ].filter((e): e is SafetyEvent => e !== null);
      if (events.some((e) => e.kind === "trade-cap")) tradeCapAlerted = true;
      const status = pingStatus(events);
      if (events.length) {
        appendJournal({ t: new Date().toISOString(), type: "alerts", status, events });
        if (status === "fail") console.error(`  ⚠ alert: ${events.filter((e) => e.severity === "fail").map((e) => e.kind).join(", ")}`);
      }
      await pingHealthcheck(status, events.length ? formatAlertBody(events, { t: new Date().toISOString() }) : undefined);
    }
  };

  // A cycle depends on third-party reads (chain RPC, price reference, tuner). Over a
  // 30-day pilot those WILL fail transiently; a failed cycle must be a skipped cycle, not
  // a dead agent. Journalled and reported to the dead-man's switch, so a persistent outage
  // is loud rather than silently "live but not trading". See supervise.ts.
  const supervisor = createSupervisor(async ({ error, consecutive }) => {
    console.error(`  ✗ cycle failed (${consecutive} in a row): ${error}`);
    appendJournal({ t: new Date().toISOString(), type: "cycle-error", error, consecutive });
    await pingHealthcheck("fail", formatAlertBody([
      { kind: "cycle-error", severity: "fail", detail: `cycle failed (${consecutive} in a row): ${error}` },
      ...(consecutive >= CIRCUIT_BREAKER_THRESHOLD
        ? [{ kind: "circuit-breaker", severity: "fail" as const, detail: `${consecutive} failures in a row ≥ ${CIRCUIT_BREAKER_THRESHOLD}: no new trades until a cycle succeeds` }]
        : []),
    ], { t: new Date().toISOString() }));
    if (consecutive >= CIRCUIT_BREAKER_THRESHOLD)
      console.error(`  ⚠ ${consecutive} consecutive failures — circuit breaker active, no new trades until one succeeds. Check RPC/network.`);
  });
  supervisorRef = supervisor; // step()'s circuit-breaker check reads this each cycle

  // Cycle watchdog (C2 / DSA-08). A cycle still running after CYCLE_TIMEOUT_MS is reported as
  // failed (journal "cycle-timeout" + healthcheck fail), but NOT aborted: it may be mid broadcast
  // sequence (a DLMM withdraw → swaps → re-add), and abandoning that loses the state the
  // sequence persists as it goes. Instead no new cycle starts while it runs: every interval that
  // finds it still in flight is skipped and pings fail again, so a hung agent stays loud.
  //
  // Default 45 min, from the code's own confirmation budgets: one cycle can legitimately do an
  // XYK swap (waitForTx: 24 x 5 s = 2 min) or a flash rebalance (2 waits x 40 x 6 s = 8 min), and
  // then a DLMM recenter (withdraw + up to READD_MAX_CHUNKS = 6 swaps + re-add = 8 waits x
  // 40 x 6 s = 32 min) — 40 min of poll sleeps before any read time. A lower bound would flag
  // healthy slow recenters. The --interval sleep starts after a cycle ends, so cycles longer than
  // the interval never overlapped; the skip below keeps it that way after the watchdog fires.
  // Validated (assessment R3-2): Number("45m") is NaN and setTimeout(NaN) fires after ~1 ms, so a
  // typo made every cycle a "timeout"; values above 2^31-1 ms overflow the same way.
  const rawCycleTimeout = process.env.CYCLE_TIMEOUT_MS;
  const CYCLE_TIMEOUT_MS = rawCycleTimeout === undefined || rawCycleTimeout === "" ? 45 * 60_000 : Number(rawCycleTimeout);
  if (!Number.isInteger(CYCLE_TIMEOUT_MS) || CYCLE_TIMEOUT_MS < 60_000 || CYCLE_TIMEOUT_MS > 2_147_483_647) {
    throw new Error(`CYCLE_TIMEOUT_MS must be whole milliseconds from 60000 to 2147483647, got "${rawCycleTimeout}"`);
  }
  let inFlight: Promise<boolean> | null = null;
  const runStep = async (): Promise<void> => {
    if (inFlight) {
      console.error("  ⛔ previous cycle still running (past the watchdog) — skipping this cycle");
      appendJournal({ t: new Date().toISOString(), type: "cycle-skipped", reason: "previous cycle still running" });
      await pingHealthcheck("fail", formatAlertBody([{ kind: "cycle-skipped", severity: "fail", detail: "the previous cycle is still running past the watchdog" }], { t: new Date().toISOString() }));
      return;
    }
    const started = Date.now();
    const run = supervisor.run(step);
    inFlight = run;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = await Promise.race([
      run.then(() => false),
      new Promise<boolean>((r) => (timer = setTimeout(() => r(true), CYCLE_TIMEOUT_MS))),
    ]);
    clearTimeout(timer);
    if (!timedOut) {
      inFlight = null;
      return;
    }
    console.error(`  ⛔ CYCLE WATCHDOG — cycle still running after ${CYCLE_TIMEOUT_MS / 1000}s; reported as failed, left to finish, no new cycle until it does`);
    appendJournal({ t: new Date().toISOString(), type: "cycle-timeout", timeoutMs: CYCLE_TIMEOUT_MS });
    await pingHealthcheck("fail", formatAlertBody([{ kind: "cycle-timeout", severity: "fail", detail: `cycle still running after ${CYCLE_TIMEOUT_MS / 1000}s; left to finish, no new cycle until it does` }], { t: new Date().toISOString() }));
    void run.then(() => {
      inFlight = null;
      console.error(`  cycle that passed the watchdog finished after ${Math.round((Date.now() - started) / 1000)}s`);
      appendJournal({ t: new Date().toISOString(), type: "cycle-late-finish", ms: Date.now() - started });
    });
  };

  if (f.interval) {
    // Guarded from the first cycle: a blip at startup must not stop the pilot beginning.
    await runStep();
    console.log(`\n(looping every ${f.interval}s — Ctrl+C to stop)`);
    while (true) {
      await sleep(f.interval * 1000);
      if (live && trades >= f.maxTrades) console.log(`\n(reached --max-trades ${f.maxTrades}; observe-only now)`);
      await runStep();
    }
  } else {
    // One-shot: a failure is a failure — surface it and exit non-zero.
    await step();
  }
}

// Start only when this file is the process entrypoint (`node --import tsx src/m1/agent-cli.ts`,
// as in deploy/deepstack-agent.service), not when a test imports it. realpath because Node
// resolves the entry module's URL through symlinks but leaves process.argv[1] as typed.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((err) => {
    console.error("agent failed:", err.message);
    process.exit(1);
  });
}
