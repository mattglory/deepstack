// DLMM recenter — the shared execution orchestrator used by BOTH the CLI (manual) and the
// agent loop (autonomous). One source of truth for the critical, gotcha-prone bits: token
// asset-name/decimals resolution (from source, never hardcoded), two-sided sizing, input
// caps, and the withdraw→re-add sequence.
//
// recenterOnce() decides open / hold / recenter and, ONLY when live===true, executes it:
//   open      (flat wallet)     -> two-sided add centered on the active bin
//   hold      (active in band)  -> nothing
//   recenter  (active drifted)  -> withdraw ALL bins, then re-add centered on the NEW active bin
// live===false is pure observe: it decides and returns, touches no key and no capital.
//
// SAFETY: every write carries the wallet's complete outflow set (post-conditions.ts; C3 / DSA-09):
// add caps the two deposit tokens, withdraw caps the pool shares burned, a swap caps its input
// and runs in Deny mode; every other wallet asset is "sends ≤ 0". Withdraw min-outs are per bin,
// from the fresh position read (withdrawMinimums); a gas reserve is always kept; target is
// hard-capped. If a withdraw does not confirm, the recenter aborts before the
// re-add (funds sit safely in the wallet as loose tokens — no half-built position).

import { isKilled } from "./kill.js";
import { assertFresh } from "./safety.js";
import { fetchNonce, fetchCallReadOnlyFunction, cvToJSON } from "@stacks/transactions";
import { withRpc, hiroFetch, currentChainTip } from "./rpc.js";
import { nodeFtBalance } from "./tip-balances.js";
import { getStxBalance, type Wallet } from "./wallet.js";
import { DLMM_POOLS, readDlmmState, readBinLiquidityStates, readShareFloors, readLocalDepth, pinMismatch, type DlmmPool, type DlmmState } from "./dlmm-read.js";
import { exceedsPoolShare } from "./agent.js";
import { setDlmmBasis, loadHistory, loadVenueBases } from "./metrics.js";
import { readUserPosition, type DlmmPosition } from "./dlmm-position.js";
import { distributeAcrossRange, buildAddLiquidity, buildWithdrawLiquidity, buildSwapSimple, isNativeStxToken, dlmmTokenKey, withdrawMinimums, type PoolRefs } from "./dlmm-write.js";
import { walletOutflowConditions, principalSendsGte, dlmmShareKey, dlmmPoolPrincipal } from "./post-conditions.js";
import { sizeTwoSidedDeposit, decideRecenter, expectedDlp, minDlpFromExpected, recenterSequenceOutcome, adjustBasisForRecenter, binSeriesVolDaily, planRebalanceSwap, divergenceBps, nextReaddStep, parseSwapResult, sumWithdrawResult } from "./dlmm-recenter.js";
import { binRangeFromVol, type RangeOpts } from "./dlmm-position.js";
import { executeDescriptor } from "./dlmm-execute.js";
import { checkNonceSafety } from "./nonce-safety.js";
import { briefError } from "./supervise.js";
import { loadPending, savePending, clearPending, pendingStatePath, otherPairPendingHoldReason, type PendingReadd } from "./dlmm-pending-state.js";
import { clearDeposit, depositPath } from "./dlmm-fees.js";
import { isPrimaryPair, pairSetting, pairSettingName } from "./dlmm-pairs.js";
import { recordDepositFromTx } from "./dlmm-fees-record.js";
import { realizedVolDaily } from "./lvr.js";

// Realised daily vol of the DLMM pair's OWN underlying price — deliberately NOT the sBTC-STX
// series applyVolBand() (agent-cli.ts) uses for the XYK band: that series is the wrong pair
// for sizing a sBTC-USDCx range. Derives an implied USD-per-sBTC ("BTC/USD") series from the
// recorded telemetry (mid = STX per sBTC, stxUsd = USD per STX; their product is USD per
// sBTC) — no new data collection needed, both are already recorded every cycle once DLMM is
// live. Returns null (-> resolveHalfWidth falls back to the fixed halfWidth) until stxUsd has
// enough history, same honesty rule as applyVolBand's null case.
//
// Single source of truth for BOTH the autonomous agent (agent-cli.ts) and the manual CLI
// (dlmm-recenter-cli.ts) — previously a private copy lived only in agent-cli.ts, and the CLI
// had no equivalent at all, just a flat ±3-bin fallback. That mismatch (a vol-scaled ±50-bin
// agent trigger against a manually-opened ±3-bin position) is what let a manual recenter on
// 2026-10-05 open a position narrow enough to drift out of range in hours while the agent's
// own trigger judged the drift insignificant and never acted. Unifying the width alone could not
// prevent that (it recurred 2026-10-07 from a manual run with no vol history); the real fix was
// decideRecenter judging the position's own edges instead of the current band.
//
// Since 2026-10-15 the preferred source is the pool's own active-bin series (binSeriesVolDaily
// in dlmm-recenter.ts), recorded every tick in metrics samples; the implied series below is
// only the fallback until ~2 days of bin readings exist. See binSeriesVolDaily for why.
//
// An extra pair (dlmm-pairs.ts) reads its own bin series from the samples' dlmmPairs. Its fallback
// is the XYK mid (STX per sBTC) for a STX/sBTC pair, the same price; any other extra pair has no
// fallback and uses its fixed or pinned width until its own bin history exists.
export type DlmmVolSource = "active-bin" | "implied-btcusd" | "implied-stxsbtc";
export function dlmmVol(pair?: string | null): { sigmaDaily: number | null; source: DlmmVolSource | null } {
  const hist = loadHistory();
  if (pair && !isPrimaryPair(pair)) {
    const own = binSeriesVolDaily(
      hist
        .map((s) => ({ t: s.t, p: s.dlmmPairs?.[pair] }))
        .filter((r) => r.p?.activeBin !== undefined && r.p?.binStep !== undefined)
        .map((r) => ({ t: r.t, bin: r.p!.activeBin as number, binStep: r.p!.binStep as number })),
    );
    if (own !== null) return { sigmaDaily: own, source: "active-bin" };
    if (pair !== "stx-sbtc") return { sigmaDaily: null, source: null };
    const implied = realizedVolDaily(hist.filter((s) => s.mid > 0).map((s) => ({ t: s.t, mid: s.mid, lpValueY: 0 })));
    return { sigmaDaily: implied, source: implied === null ? null : "implied-stxsbtc" };
  }
  const fromBins = binSeriesVolDaily(
    hist
      .filter((s) => s.dlmmActiveBin !== undefined && s.dlmmBinStep !== undefined)
      .map((s) => ({ t: s.t, bin: s.dlmmActiveBin as number, binStep: s.dlmmBinStep as number })),
  );
  if (fromBins !== null) return { sigmaDaily: fromBins, source: "active-bin" };
  const implied = realizedVolDaily(
    hist
      .filter((s) => s.mid > 0 && (s.stxUsd ?? 0) > 0)
      .map((s) => ({ t: s.t, mid: s.mid * (s.stxUsd as number), lpValueY: 0 })),
  );
  return { sigmaDaily: implied, source: implied === null ? null : "implied-btcusd" };
}
export function dlmmSigmaDaily(pair?: string | null): number | null {
  return dlmmVol(pair).sigmaDaily;
}

// The ONE place that decides vol-scaled vs. fixed-fallback half-width — used by recenterOnce()
// below AND by the manual CLI directly, so the two can never again size positions differently
// for the same live conditions.
//
// DLMM_PIN_HALF_WIDTH (1-50) overrides the vol-scaled width for both the agent and the CLI's
// default. It exists so a corrected vol input can ship without silently narrowing the live
// range: the width is a fee-vs-recenter-loss trade-off decided on measured fee data, not a
// side effect of a measurement fix (2026-10-15). An explicit CLI --half-width still wins.
// An extra pair is pinned by its own DLMM_PIN_HALF_WIDTH__<PAIR>, never the primary's.
export function pinnedHalfWidth(pair?: string | null): number | null {
  const raw = pairSetting("DLMM_PIN_HALF_WIDTH", pair);
  if (raw === undefined) return null;
  const n = Number(raw);
  const name = isPrimaryPair(pair) ? "DLMM_PIN_HALF_WIDTH" : pairSettingName("DLMM_PIN_HALF_WIDTH", pair as string);
  if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error(`${name} must be a whole number from 1 to 50 (got '${raw}')`);
  return n;
}
export function resolveHalfWidth(sigmaDaily: number | null | undefined, binStepBps: number, fallbackHalfWidth: number, rangeOpts: RangeOpts = {}, pair?: string | null): number {
  const pinned = pinnedHalfWidth(pair);
  if (pinned !== null) return pinned;
  return sigmaDaily != null && sigmaDaily > 0
    ? binRangeFromVol(sigmaDaily, binStepBps, { maxHalfWidthBins: 50, ...rangeOpts }).halfWidthBins
    : fallbackHalfWidth;
}

const GAS_RESERVE_USTX = 100_000_000n; // keep 100 STX for gas
// Slippage margin for the per-bin min-dlp guard (dlmm-recenter.ts's expectedDlp), matching the
// codebase's other default slippage (agent.ts's slippageBps: 100). Covers price movement between
// simulation and confirmation, and the active-bin liquidity fee expectedDlp deliberately doesn't
// model. NOT the old MIN_DLP flat-10000 constant — that was the Sep 21 incident's root cause
// (see docs/… incident note): every bin in a multi-position add shared one floor regardless of
// its own size, aborting the whole transaction whenever any thin outer bin couldn't clear it.
const ADD_MIN_DLP_SLIPPAGE_BPS = 100;
const FEE_USTX = 300_000n;
const DEADLINE_SECS = 600;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface TokenMeta { principal: string; native: boolean; asset: string; decimals: number }

/** Resolve a token's real SIP-010 asset name + decimals from its own contract (never hardcode). */
export async function resolveToken(principal: string): Promise<TokenMeta> {
  if (isNativeStxToken(principal)) return { principal, native: true, asset: "", decimals: 6 };
  const [addr, name] = principal.split(".");
  const iface = await withRpc((baseUrl) => hiroFetch(baseUrl)(`${baseUrl}/v2/contracts/interface/${addr}/${name}`).then((r) => r.json()));
  const asset = ((iface.fungible_tokens ?? []).map((f: any) => f.name).find((n: string) => !/locked/.test(n))) ?? name;
  let decimals = 6;
  try {
    const dj = cvToJSON(await withRpc((baseUrl) => fetchCallReadOnlyFunction({ contractAddress: addr, contractName: name, functionName: "get-decimals", functionArgs: [], network: "mainnet", senderAddress: addr, client: { baseUrl, fetch: hiroFetch(baseUrl) } }))) as any;
    decimals = Number(dj?.value?.value ?? dj?.value ?? 6);
  } catch { /* keep default */ }
  return { principal, native: false, asset, decimals };
}

export async function ftBalance(addr: string, assetId: string): Promise<bigint> {
  if (currentChainTip()) return nodeFtBalance(addr, assetId); // pinned snapshot (rpc.ts atChainTip, R105-1)
  const j = await withRpc((baseUrl) => hiroFetch(baseUrl)(`${baseUrl}/extended/v1/address/${addr}/balances`).then((r) => r.json()));
  const ft = j.fungible_tokens ?? {};
  return ft[assetId] ? BigInt(ft[assetId].balance) : 0n;
}

// Single-source third-party price feeds — no Stacks RPC failover applies (not a Hiro-shaped
// API, and there's only one configured source), but still bounded so a hung request can't
// block a recenter cycle indefinitely. A price older than EXTERNAL_PRICE_MAX_AGE_SECS (safety.ts,
// default 15 min) is refused like a missing one (C5 / DSA-11): DefiLlama's own timestamp.
const PRICE_FETCH_TIMEOUT_MS = 10_000;

async function llamaPrice(id: string, what: string): Promise<number> {
  const j = await (await fetch(`https://coins.llama.fi/prices/current/coingecko:${id}`, { signal: AbortSignal.timeout(PRICE_FETCH_TIMEOUT_MS) })).json();
  const c = j?.coins?.[`coingecko:${id}`];
  if (!(c?.price > 0)) throw new Error(`could not read ${what} price`);
  assertFresh(Number(c.timestamp), `${what} price (DefiLlama)`);
  return c.price;
}

export async function stxPriceUsd(): Promise<number> {
  return llamaPrice("blockstack", "STX");
}

export async function btcPriceUsd(): Promise<number> {
  return llamaPrice("bitcoin", "BTC");
}

/** USD price of a pool's X token: STX facade -> STX, sBTC -> BTC, a stablecoin -> $1. */
export async function priceOfToken(tok: TokenMeta): Promise<number> {
  if (tok.native || /token-stx/.test(tok.principal)) return stxPriceUsd();
  if (/sbtc/i.test(tok.asset) || /sbtc/i.test(tok.principal)) return btcPriceUsd();
  if (/usdc|usdh|usda|susd/i.test(tok.asset)) return 1;
  throw new Error(`no USD price mapping for token ${tok.principal} (asset ${tok.asset})`);
}

export async function waitForTx(txid: string, log: (s: string) => void): Promise<string> {
  return (await waitForTxResult(txid, log)).status;
}

/** One status read, no waiting: "pending", "success", an abort status, or "unknown" on a read error. */
export async function txStatusOnce(txid: string): Promise<{ status: string; repr?: string }> {
  try {
    const j = await withRpc((baseUrl) =>
      hiroFetch(baseUrl)(`${baseUrl}/extended/v1/tx/${txid}`).then((res) => {
        if (!res.ok) throw new Error(`tx status fetch failed: ${res.status}`);
        return res.json() as Promise<{ tx_status?: string; tx_result?: { repr?: string } }>;
      }),
    );
    return { status: j.tx_status ?? "unknown", repr: j.tx_result?.repr };
  } catch {
    return { status: "unknown" };
  }
}

/** Like waitForTx, plus the Clarity result repr (swap in/out, withdraw amounts). */
export async function waitForTxResult(txid: string, log: (s: string) => void): Promise<{ status: string; repr?: string }> {
  log(`  ${txid} — confirming…`);
  for (let i = 0; i < 40; i++) {
    await sleep(6000);
    try {
      const j = await withRpc((baseUrl) =>
        hiroFetch(baseUrl)(`${baseUrl}/extended/v1/tx/${txid}`).then((res) => {
          if (!res.ok) throw new Error(`tx status fetch failed: ${res.status}`);
          return res.json() as Promise<{ tx_status?: string; tx_result?: { repr?: string } }>;
        }),
      );
      if (j.tx_status && j.tx_status !== "pending") {
        log(`  status: ${j.tx_status}${j.tx_result?.repr ? `  ${briefError(j.tx_result.repr, 200)}` : ""}`);
        return { status: j.tx_status, repr: j.tx_result?.repr };
      }
    } catch {
      // no endpoint answered (or all timed out) this poll — treat as still-pending, retry
    }
  }
  return { status: "timeout" };
}

export interface RecenterConfig {
  pair: string;
  halfWidth: number; // fallback/floor when sigmaDaily is absent — always used by the manual CLI
  targetUsd: number;
  maxTargetUsd?: number;
  // Vol-adaptive width (opt-in): when set and usable, the DLMM pair's OWN realised vol (not the
  // XYK pair's — see agent-cli.ts) replaces halfWidth via binRangeFromVol, using the pool's real
  // on-chain bin step. Widens the NEXT deployed range during vol spikes, instead of thrashing a
  // fixed-width band against a trending price (the DLMM analogue of bandBpsFromVol for the XYK
  // rebalance band). It no longer moves the recenter trigger: decideRecenter judges the live
  // position's real edges, so a position opened at any width recenters once price leaves it.
  sigmaDaily?: number | null;
  rangeOpts?: RangeOpts;
  // Attended use only (dlmm-recenter-cli `force-recenter`): recenter even though price is inside
  // the position, e.g. to apply a new width, through exactly the path the agent uses on its own.
  force?: boolean;
}
export interface RecenterResult {
  action: "open" | "hold" | "recenter" | "skip";
  reason: string;
  activeBin: number;
  posLo: number | null;
  posHi: number | null;
  posX: number;
  posY: number;
  halfWidth: number;
  executed: boolean;
  // True only for a deliberate pre-broadcast skip (kill switch, nonce-gate) — distinguishes
  // "chose not to try this cycle" from "tried and the chain rejected it", so a caller counting
  // consecutive failures (agent-cli.ts's DLMM_FAIL_STREAK_LIMIT) doesn't penalize a condition
  // that's expected to clear on its own next cycle.
  skipped?: boolean;
  withdrawTxid?: string;
  addTxid?: string;
  // Needs a human to look (a pending re-add that couldn't finish this cycle). The caller alerts
  // without counting it as a failed add, so DLMM isn't switched off while it retries.
  alert?: boolean;
}

// Read a token's wallet balance (native STX or SIP-010), in the token's base units.
async function tokenBalance(w: Wallet, tok: TokenMeta): Promise<bigint> {
  if (tok.native) return (await getStxBalance(w.address, w.network)).microStx;
  return ftBalance(w.address, `${tok.principal}::${tok.asset}`);
}

// Build + broadcast a two-sided add centered on `activeBin`. Handles X = native STX (stx-usdcx)
// or a SIP-010 like sBTC (sbtc-usdcx): price + decimals come from the resolved token, input caps
// branch native/FT automatically. Returns txid, or throws.
// `amounts`, when given, are the exact X/Y to add (the recenter path re-adds what it withdrew,
// see the recenter's step 3/3); otherwise the add is sized 50/50 to cfg.targetUsd from balances.
async function executeAdd(w: Wallet, poolDef: DlmmPool, st: DlmmState, xTok: TokenMeta, yTok: TokenMeta, cfg: RecenterConfig, log: (s: string) => void, amounts?: { xBase: bigint; yBase: bigint }): Promise<string> {
  // Configurable, not a bare 250 — the live agent never overrides cfg.maxTargetUsd, so this
  // was also capping every future autonomous recenter of the position at $250, not just a
  // one-off manual open (found 2026-09-30 sizing a deliberate $600 position — the position
  // would have shrunk back to $250 the moment it next needed a genuine recenter).
  const cap = maxTargetUsd(cfg);
  if (!(cfg.targetUsd > 0) || cfg.targetUsd > cap) throw new Error(`target must be >0 and ≤ ${cap}`);
  const xPrice = await priceOfToken(xTok);
  const yPrice = await priceOfToken(yTok); // 1 for USDCx; BTC/USD when Y is sBTC (stx-sbtc)
  const nativeStx = (await getStxBalance(w.address, w.network)).microStx;
  if (nativeStx < FEE_USTX) throw new Error(`insufficient native STX for gas (need ~${Number(FEE_USTX) / 1e6})`);
  // X available: if X IS native STX, keep the gas reserve out of it; otherwise use the full FT balance.
  const xBalRaw = await tokenBalance(w, xTok);
  const availX = xTok.native ? (xBalRaw > GAS_RESERVE_USTX ? xBalRaw - GAS_RESERVE_USTX : 0n) : xBalRaw;
  const availY = await tokenBalance(w, yTok);
  const size = amounts
    ? capToTarget(
        { xBase: amounts.xBase > availX ? availX : amounts.xBase, yBase: amounts.yBase > availY ? availY : amounts.yBase },
        xPrice, xTok.decimals, yTok.decimals, cap, yPrice,
      )
    : sizeTwoSidedDeposit(cfg.targetUsd, xPrice, availX, availY, xTok.decimals, yTok.decimals, yPrice);
  if (size.xBase <= 0n || size.yBase <= 0n)
    throw new Error(`cannot size two-sided: ${xTok.asset || "STX"} ${Number(availX) / 10 ** xTok.decimals}, ${yTok.asset} ${Number(availY) / 10 ** yTok.decimals}`);
  const deposits = distributeAcrossRange(st.activeBinId, cfg.halfWidth, size.xBase, size.yBase);

  // Per-bin min-dlp, sized from each bin's OWN live state (dlmm-recenter.ts's expectedDlp) — the
  // Sep 21 incident (15 real aborted transactions) happened because a single flat floor was
  // applied to every bin in a multi-position add regardless of how many shares that bin's slice
  // actually mints. Throws if any bin can't be read: an incomplete pre-flight must not broadcast
  // a real transaction on a partial guess, same discipline dlmm-position.ts's readUserPosition
  // already applies to reading an existing position.
  const bins = await readBinLiquidityStates(poolDef, st.coreAddress, st.initialPrice, st.binStep, deposits.map((d) => d.signedBin));
  const { minBinShares, minBurntShares } = await readShareFloors(st.coreAddress);
  const sized = deposits.map((d) => {
    const bin = bins.get(d.signedBin);
    if (!bin) throw new Error(`no live state for bin ${d.signedBin} — aborting add rather than guessing min-dlp`);
    const expected = expectedDlp(d.xAmount, d.yAmount, bin, minBurntShares);
    const floor = bin.binShares === 0n ? minBinShares : 1n; // the core's own floor is EMPTY-bin-only
    return { ...d, minDlp: minDlpFromExpected(expected, ADD_MIN_DLP_SLIPPAGE_BPS, floor) };
  });

  const desc = buildAddLiquidity({ poolName: poolDef.name, xToken: xTok.principal, yToken: yTok.principal } as PoolRefs, sized, { deadlineTime: Math.floor(Date.now() / 1000) + DEADLINE_SECS });
  const sumX = deposits.reduce((s, d) => s + d.xAmount, 0n);
  const sumY = deposits.reduce((s, d) => s + d.yAmount, 0n);
  // Allow mode (see dlmm-execute.ts): the pool's share-tag NFTs are burned and re-minted.
  const pcs = walletOutflowConditions(w.address, [
    // 2% headroom for the pool's liquidity fee; +0.3 STX only when X is native STX (the fee leg).
    { key: dlmmTokenKey(xTok.principal, xTok.asset), max: sumX + sumX / 50n + (xTok.native ? 300_000n : 0n) },
    { key: dlmmTokenKey(yTok.principal, yTok.asset), max: sumY + sumY / 50n },
  ]);
  const xh = (Number(sumX) / 10 ** xTok.decimals).toFixed(xTok.decimals === 8 ? 6 : 3);
  log(`  add: ${xh} ${xTok.asset || "STX"} + ${(Number(sumY) / 10 ** yTok.decimals).toFixed(3)} ${yTok.asset} across ${deposits.length} bins [${deposits[0].signedBin}..${deposits[deposits.length - 1].signedBin}]`);
  const nonce = await withRpc((baseUrl) => fetchNonce({ address: w.address, network: "mainnet", client: { baseUrl, fetch: hiroFetch(baseUrl) } }));
  const r = await executeDescriptor(desc, { live: true, yesMainnet: true, senderKey: w.key, postConditions: pcs, feeMicroStx: FEE_USTX, nonce });
  if (!r.txid) throw new Error("add broadcast returned no txid");
  return r.txid;
}

// An extra pair's ceiling is its own DLMM_MAX_TARGET_USD__<PAIR> (same 250 default).
function maxTargetUsd(cfg: RecenterConfig): number {
  return cfg.maxTargetUsd ?? Number(pairSetting("DLMM_MAX_TARGET_USD", cfg.pair) ?? 250);
}

// Scale an explicit re-add down proportionally if it would exceed the configured ceiling (USD).
// yPriceUsd: 1 for a USDCx pool; for a pool whose Y isn't a dollar (stx-sbtc) its real price.
function capToTarget(a: { xBase: bigint; yBase: bigint }, xPriceUsd: number, xDec: number, yDec: number, capUsd: number, yPriceUsd = 1) {
  const valueUsd = (Number(a.xBase) / 10 ** xDec) * xPriceUsd + (Number(a.yBase) / 10 ** yDec) * yPriceUsd;
  if (!(valueUsd > capUsd)) return { ...a, valueUsd };
  const f = capUsd / valueUsd;
  return { xBase: BigInt(Math.floor(Number(a.xBase) * f)), yBase: BigInt(Math.floor(Number(a.yBase) * f)), valueUsd: capUsd };
}

// Per-bin withdraw min-out tolerance (withdrawMinimums). A recenter only withdraws once the active
// bin is more than the hysteresis outside the position (decideRecenter), so every bin withdrawn is
// single-sided and its contents change only if the price re-enters it before the withdraw lands
// (a full conversion that no tolerance would absorb) or by rounding (a base unit). 5% is
// therefore wide for an honest fill, and still catches a pool or core paying out materially
// less than the position just read.
const WITHDRAW_MIN_OUT_TOLERANCE_BPS = Number(process.env.DLMM_WITHDRAW_MIN_OUT_TOLERANCE_BPS ?? 500);
const REBALANCE_SLIPPAGE_BPS = Number(process.env.DLMM_REBALANCE_SLIPPAGE_BPS ?? 100);
const REBALANCE_MAX_DIVERGENCE_BPS = Number(process.env.DLMM_REBALANCE_MAX_DIVERGENCE_BPS ?? 300);
// Largest single rebalance swap, in USD (the name predates pools whose Y isn't a dollar; it is
// converted to the pool's Y units at the swap). The attended conversions on 2026-10-27 went
// through in chunks of $600-700 with ~0.5% slippage; a single $2,100 swap would likely miss min-out.
const REBALANCE_CHUNK_VALUE_Y = Number(process.env.DLMM_REBALANCE_CHUNK_VALUE_Y ?? 600);

// Amount actually received by a withdraw (balance after minus before), never negative. Measuring
// the wallet delta, not the position read, means the re-add only ever uses this position's own
// tokens: the XYK side's free sBTC sitting in the same wallet is never pulled into the DLMM.
const delta = (after: bigint, before: bigint) => (after > before ? after - before : 0n);
// Known limit: balances come from the Hiro indexer. If it lags a block behind a confirmed tx the
// delta reads short; the effect is a smaller swap or the fallback sizing (the old behaviour), and
// the add is always capped by the real wallet balance and the configured ceiling.

/**
 * One recenter cycle. live===false: decide + return (observe). live===true: execute the decision.
 * Never throws to the caller on execution failure of a sub-step is the caller's concern — here we
 * throw so the agent's own try/catch journals it and the tick survives.
 */
export async function recenterOnce(w: Wallet, cfg: RecenterConfig, live: boolean, log: (s: string) => void = () => {}): Promise<RecenterResult> {
  const poolDef = DLMM_POOLS.find((p) => p.key === cfg.pair);
  if (!poolDef) throw new Error(`unknown DLMM pair '${cfg.pair}'`);
  // Every read before the decision. A failure here means nothing was attempted, so it returns a
  // skip instead of throwing: the caller counts a throw as a FAILED ADD, and on 2026-10-11 two
  // flaky Hiro reads ("could not read pool state") tripped the 2-failure stop and switched DLMM
  // trading off for 10+ hours with no transaction ever sent.
  let st!: DlmmState;
  let xTok!: TokenMeta;
  let yTok!: TokenMeta;
  let pos!: DlmmPosition;
  try {
    const s0 = await readDlmmState(poolDef);
    if (!s0) throw new Error(`could not read pool state for ${cfg.pair}`);
    st = s0;
    [xTok, yTok] = await Promise.all([resolveToken(st.xToken), resolveToken(st.yToken)]);
    // C4 / DSA-10: stop before any sizing, descriptor or broadcast if the RPC disagrees with
    // the pool's pinned tokens/core/decimals. A skip (no attempt, so no failed-add count), but
    // with alert set: a mismatch means an RPC or registry problem a human must look at.
    const mismatch = pinMismatch(poolDef, st, xTok, yTok);
    if (mismatch) {
      log(`  [dlmm] ⛔ pool does not match its pinned definition: ${mismatch} — no DLMM broadcast this cycle`);
      return {
        action: "skip", reason: `RPC values differ from the pinned pool definition: ${mismatch}`,
        activeBin: st.activeBinId, posLo: null, posHi: null, posX: 0, posY: 0, halfWidth: cfg.halfWidth,
        executed: false, skipped: true, alert: true,
      };
    }
    pos = await readUserPosition(poolDef, w.address);
  } catch (err) {
    return {
      action: "skip", reason: `read failed before any broadcast: ${briefError((err as Error).message)}`,
      // The configured width, not the fallback: the pool's bin step is unknown here, so this is
      // the pin if set (it was logging "±25 (pinned)" with a ±50 pin, 2026-10-27).
      activeBin: -1, posLo: null, posHi: null, posX: 0, posY: 0, halfWidth: (() => { try { return pinnedHalfWidth(cfg.pair); } catch { return null; } })() ?? cfg.halfWidth,
      executed: false, skipped: true,
    };
  }
  const halfWidth = resolveHalfWidth(cfg.sigmaDaily, st.binStep, cfg.halfWidth, cfg.rangeOpts, cfg.pair);
  const effCfg: RecenterConfig = { ...cfg, halfWidth };
  // A pending re-add from an earlier cycle takes priority over a fresh decision: the position is
  // empty because the agent withdrew it, not because it should open from wallet balances.
  const pendingPath = pendingStatePath(cfg.pair); // the primary's file, or this extra pair's own
  const pendingNow = loadPending(pendingPath);
  if (pendingNow && pendingNow.pair === cfg.pair) {
    if (pos.bins.length > 0) {
      log(`  [dlmm] a pending re-add was recorded but a position exists again; discarding the pending record`);
      clearPending(pendingPath);
    } else {
      const baseP: RecenterResult = {
        action: "recenter", reason: "resuming pending re-add", activeBin: st.activeBinId, posLo: null, posHi: null,
        posX: 0, posY: 0, halfWidth, executed: false,
      };
      if (!live) return { ...baseP, reason: "pending re-add (observe: not resumed)" };
      if (!cfg.force && isKilled()) return { ...baseP, reason: "kill switch engaged — pending re-add not resumed", skipped: true };
      const ns = await checkNonceSafety(w.address).catch((err) => ({ safe: false, reason: `nonce check failed: ${(err as Error).message}` }));
      if (!ns.safe) return { ...baseP, reason: ns.reason ?? "nonce check failed", skipped: true };
      return readdPending(w, poolDef, st, xTok, yTok, effCfg, pendingNow, baseP, log);
    }
  }
  const decided = decideRecenter(st.activeBinId, { lo: pos.lowerSignedBin, hi: pos.upperSignedBin }, halfWidth);
  const dec = cfg.force && pos.bins.length > 0 ? { ...decided, action: "recenter" as const, reason: `forced recenter (attended) to ±${halfWidth} around ${st.activeBinId}` } : decided;
  const base: RecenterResult = {
    action: dec.action, reason: dec.reason, activeBin: st.activeBinId,
    posLo: pos.lowerSignedBin, posHi: pos.upperSignedBin,
    // Real decimals, not a flat 1e6 — sBTC is 8 decimals, so the old hardcoded /1e6 made
    // every journalled posX 100x too large for this pool (0.18 logged vs the true 0.0018).
    // Cosmetic only: nothing reads posX/posY for any reported figure (dlmmValueY, P&L, the
    // dashboard, and pnl.ts all use their own correctly-decimalled reads), but the raw
    // journal itself is part of the public evidence trail and should be right on its own
    // terms. Found 2026-09-30 while reconciling a Bitflow position value.
    posX: +(Number(pos.totalX) / 10 ** xTok.decimals).toFixed(4), posY: +(Number(pos.totalY) / 10 ** yTok.decimals).toFixed(4),
    halfWidth, executed: false,
  };
  if (dec.action === "hold" || !live) return base;
  // R89-1: the pairs share one wallet. While ANOTHER pair's re-add is pending, its withdrawn
  // tokens sit loose in the balance this pair's open would size from and its recenter's swaps
  // would spend (capToTarget caps to the recorded amounts, not to what is actually this pair's).
  // Holds attended opens too: complete or abandon the other pair's re-add first.
  const crossHold = otherPairPendingHoldReason(pendingPath);
  if (crossHold) return { ...base, action: "hold", reason: crossHold, skipped: true };
  // An extra pair (dlmm-pairs.ts) is never opened by the agent: an open sizes from wallet balances
  // the XYK position and the primary pair also draw on. Opening is attended (cfg.force).
  if (dec.action === "open" && !isPrimaryPair(cfg.pair) && !cfg.force) {
    return { ...base, action: "hold", reason: "no position; an extra pair is only opened by hand (m1:dlmm-recenter -- open)", skipped: true };
  }

  // The manual kill switch (safety.ts's own check) previously covered only the XYK path — the
  // Sep 21 incident's failure loop ran for ~7 hours with no way to stop it short of editing
  // .env and restarting the whole process. Same check, same file (KILL), now here too.
  // An attended force-recenter is run by the operator with the agent paused, so KILL is expected.
  if (!cfg.force && isKilled()) {
    return { ...base, reason: "kill switch engaged — DLMM broadcast skipped", skipped: true };
  }

  // Same fail-closed nonce-gap / pending-tx check as the XYK path (agent-cli.ts) — a
  // withdraw-then-add recenter is two sequential broadcasts, so a stuck prior tx here is
  // exactly the condition that risks piling nonces on top of an unconfirmed one.
  const nonceSafety = await checkNonceSafety(w.address).catch(
    (err) => ({ safe: false, reason: `nonce check failed: ${(err as Error).message}`, missingNonces: [], mempoolPending: 0 }),
  );
  if (!nonceSafety.safe) return { ...base, reason: nonceSafety.reason ?? "nonce check failed", skipped: true };

  // Exit-liquidity guard, DLMM's turn (found 2026-09-30): the XYK path has always refused to
  // grow a position past MAX_POOL_SHARE_BPS of the pool (exceedsPoolShare, agent.ts) — DLMM
  // never had the equivalent, same shape of gap as the safety-gate bug fixed in f1ec66c. Uses
  // LOCAL depth around the active bin (get-bin-balances across ±halfWidth), not whole-pool TVL:
  // concentrated liquidity is *supposed* to be a large share of its own narrow range, that's
  // the point of it, so the comparison that matters is against the liquidity actually competing
  // in that range, not the pool's total value across every price the pool has ever touched.
  // Separate default from XYK's 2% (DLMM_MAX_POOL_SHARE_BPS, default 10%) for that reason.
  let poolPrice!: number; // Y per X at the active bin, human units; reused by the reference check below
  {
    const [depth, activeBinState] = await Promise.all([
      readLocalDepth(poolDef, st.activeBinId, halfWidth),
      readBinLiquidityStates(poolDef, st.coreAddress, st.initialPrice, st.binStep, [st.activeBinId]).then(
        (m) => m.get(st.activeBinId),
      ),
    ]);
    if (!activeBinState) return { ...base, reason: "could not read active-bin price for pool-share check", skipped: true };
    const priceYPerX = (Number(activeBinState.binPrice) / 1e8) * 10 ** (xTok.decimals - yTok.decimals);
    poolPrice = priceYPerX;
    const localPoolValueY =
      (Number(depth.xTotal) / 10 ** xTok.decimals) * priceYPerX + Number(depth.yTotal) / 10 ** yTok.decimals;
    // The cap compares USD with USD: Y is a dollar for a USDCx pool, sBTC for stx-sbtc. A price
    // read failure here is a skip, like the reads above.
    let yUsd: number;
    try {
      yUsd = await priceOfToken(yTok);
    } catch (err) {
      return { ...base, reason: `could not price ${yTok.asset || "STX"} for the pool-share check: ${briefError((err as Error).message)}`, skipped: true };
    }
    const localPoolValueUsd = localPoolValueY * yUsd;
    const capBps = Number(process.env.DLMM_MAX_POOL_SHARE_BPS ?? 1000);
    if (exceedsPoolShare(0, cfg.targetUsd, localPoolValueUsd, capBps)) {
      return {
        ...base,
        reason: `skip — local pool-share cap (target $${cfg.targetUsd} vs ~$${localPoolValueUsd.toFixed(0)} local depth, cap ${capBps / 100}%)`,
        skipped: true,
      };
    }
  }

  // Reference check of the pool's own price before anything is sized from it or withdrawn
  // (C5 / DSA-11). The open used to size and add, and the recenter used to withdraw, with no
  // pool-vs-reference comparison at all; only the re-add's rebalance swaps had one
  // (nextReaddStep). Same bound as those swaps (DLMM_REBALANCE_MAX_DIVERGENCE_BPS, default 300)
  // and the same reference (priceOfToken). Fails closed: no broadcast, alert set, and the reason
  // is journalled with the result. A skip, not a failed attempt (nothing was sent).
  {
    let refPrice: number;
    try {
      refPrice = (await priceOfToken(xTok)) / (await priceOfToken(yTok));
    } catch (err) {
      log(`  [dlmm] ⛔ reference price unavailable (${briefError((err as Error).message)}) — no DLMM ${dec.action} this cycle`);
      return { ...base, reason: `reference price unavailable before ${dec.action}: ${briefError((err as Error).message)}`, skipped: true, alert: true };
    }
    const div = divergenceBps(poolPrice, refPrice);
    if (!(div <= REBALANCE_MAX_DIVERGENCE_BPS)) {
      log(`  [dlmm] ⛔ active-bin price ${poolPrice} is ${div}bps from the reference ${refPrice} (max ${REBALANCE_MAX_DIVERGENCE_BPS}) — no DLMM ${dec.action} this cycle`);
      return { ...base, reason: `active-bin price ${div}bps from the reference (max ${REBALANCE_MAX_DIVERGENCE_BPS}bps) — ${dec.action} not started`, skipped: true, alert: true };
    }
  }

  if (dec.action === "open") {
    if (!cfg.force && isKilled()) return { ...base, reason: "kill switch engaged — DLMM open skipped", skipped: true };
    const addTxid = await executeAdd(w, poolDef, st, xTok, yTok, effCfg, log);
    const s = await waitForTx(addTxid, log);
    if (s === "success") {
      await recordDepositFromTx(addTxid, w.address, cfg.pair, log);
      // Explicit basis reset, not left to recordSample()'s passive detection — see
      // setDlmmBasis's own doc comment for why. Re-read the confirmed position rather than
      // reuse the pre-broadcast target: the actual deposited legs can differ slightly from
      // what was sized (price moved between building and confirming).
      try {
        const confirmedPos = await readUserPosition(poolDef, w.address);
        setDlmmBasis({
          xQty: Number(confirmedPos.totalX) / 10 ** xTok.decimals,
          yQty: Number(confirmedPos.totalY) / 10 ** yTok.decimals,
          t: new Date().toISOString(),
        }, cfg.pair);
      } catch (err) {
        log(`  (basis reset skipped: ${(err as Error).message})`);
      }
    }
    return { ...base, executed: s === "success", addTxid, reason: s === "success" ? "opened" : `open ${s}` };
  }

  // recenter: withdraw all, then re-add centered on the (re-read) active bin
  // Min-outs: until C3 (DSA-09) every bin's minX/minY was a nominal 1 (external review, 2026-09,
  // security summary issue #9), the one place the agent accepted an arbitrarily bad fill on
  // exit, because a tighter min-out risks the withdraw itself reverting mid-recenter. Now each
  // side of each bin must return at least (1 - DLMM_WITHDRAW_MIN_OUT_TOLERANCE_BPS) of what the
  // fresh position read shows (still never below 1). The revert risk is kept small by the width
  // (see WITHDRAW_MIN_OUT_TOLERANCE_BPS), and a revert is the safe failure: the sequence stops
  // before the re-add with the position untouched (recenterSequenceOutcome), it counts as one
  // failed attempt, and the next cycle re-reads the position and retries.
  const withdrawals = withdrawMinimums(pos.bins, WITHDRAW_MIN_OUT_TOLERANCE_BPS);
  const wdesc = buildWithdrawLiquidity({ poolName: poolDef.name, xToken: st.xToken, yToken: st.yToken } as PoolRefs, withdrawals, { deadlineTime: Math.floor(Date.now() / 1000) + DEADLINE_SECS });
  // The only thing that leaves the wallet is the pool shares burned (the core's pool-burn), at
  // most exactly the shares being withdrawn; sBTC/USDCx only come in. Allow mode: see dlmm-execute.ts.
  const wpcs = walletOutflowConditions(w.address, [
    { key: dlmmShareKey(poolDef.name), max: withdrawals.reduce((s, b) => s + b.amount, 0n) },
  ]);
  // The re-add refuses a target above the ceiling (executeAdd), so refuse it here, before the
  // withdraw: otherwise the position is pulled out, swapped, and left loose (found by the B5
  // fault harness). A config error for a human, so a skip with an alert, not a failed attempt.
  const cap = maxTargetUsd(cfg);
  if (!(cfg.targetUsd > 0) || cfg.targetUsd > cap) {
    return { ...base, reason: `target $${cfg.targetUsd} must be >0 and ≤ DLMM_MAX_TARGET_USD $${cap} — recenter not started`, skipped: true, alert: true };
  }
  log(`  recenter 1/3 — withdraw ${pos.bins.length} bins`);
  // Re-checked immediately before each broadcast of the sequence (C8 / DSA-27), not only once
  // per cycle: an operator halt engaged mid-recenter stops before the next transaction.
  if (!cfg.force && isKilled()) return { ...base, reason: "kill switch engaged — DLMM withdraw skipped", skipped: true };
  const wnonce = await withRpc((baseUrl) => fetchNonce({ address: w.address, network: "mainnet", client: { baseUrl, fetch: hiroFetch(baseUrl) } }));
  const wr = await executeDescriptor(wdesc, { live: true, yesMainnet: true, senderKey: w.key, postConditions: wpcs, feeMicroStx: FEE_USTX, nonce: wnonce });
  if (!wr.txid) throw new Error("withdraw returned no txid");
  const wres = await waitForTxResult(wr.txid, log);
  // The sequencing rule itself (abort before re-add on anything but a successful withdraw)
  // lives in recenterSequenceOutcome (dlmm-recenter.ts) — pure, unit-tested — not inlined here.
  if (wres.status !== "success") {
    const outcome = recenterSequenceOutcome(wres.status, null);
    return { ...base, executed: outcome.executed, withdrawTxid: wr.txid, reason: outcome.reason };
  }
  // Exactly what came back, from the withdraw's own result (no indexer lag); the position read
  // just before the withdraw is the fallback.
  const got = sumWithdrawResult(wres.repr) ?? { x: pos.totalX, y: pos.totalY };
  const xu = 10 ** xTok.decimals, yu = 10 ** yTok.decimals;
  const pending: PendingReadd = {
    pair: cfg.pair, xBase: got.x, yBase: got.y,
    before: { x: Number(pos.totalX) / xu, y: Number(pos.totalY) / yu },
    t: new Date().toISOString(), abortedSwaps: 0,
  };
  savePending(pending, pendingStatePath(cfg.pair));
  clearDeposit(depositPath(cfg.pair)); // the bins are gone; the re-add records its own deposit
  log(`  withdrew ${Number(got.x) / xu} ${xTok.asset || "STX"} + ${Number(got.y) / yu} ${yTok.asset}; recorded as a pending re-add`);
  const res = await readdPending(w, poolDef, st, xTok, yTok, effCfg, pending, base, log);
  return { ...res, withdrawTxid: wr.txid };
}

const READD_MAX_CHUNKS = 6; // swaps per cycle; the rest resumes next cycle
const READD_MAX_ABORTED_SWAPS = 3; // consecutive on-chain swap failures before waiting for a human

// Rebalance a pending re-add toward 50/50 in chunks, then re-add all of it. If it can't finish
// this cycle the tokens stay withdrawn and recorded; the result asks the caller to alert.
async function readdPending(
  w: Wallet, poolDef: DlmmPool, st: DlmmState, xTok: TokenMeta, yTok: TokenMeta, cfg: RecenterConfig,
  pending: PendingReadd, base: RecenterResult, log: (s: string) => void,
): Promise<RecenterResult> {
  const xu = 10 ** xTok.decimals, yu = 10 ** yTok.decimals;
  const pendingPath = pendingStatePath(pending.pair); // the primary's file, or this extra pair's own
  const waitResult = (reason: string): RecenterResult => {
    log(`  ⚠ re-add not finished: ${reason}. Tokens stay withdrawn (pending re-add saved); retrying next cycle.`);
    return { ...base, executed: false, skipped: true, alert: true, reason: `re-add pending: ${reason}` };
  };
  // A swap from an earlier cycle that hadn't confirmed: settle it before planning anything.
  if (pending.pendingSwap) {
    const prev = await txStatusOnce(pending.pendingSwap.txid);
    if (prev.status === "pending" || prev.status === "unknown") return waitResult(`earlier rebalance swap ${pending.pendingSwap.txid} still unconfirmed`);
    const fillPrev = prev.status === "success" ? parseSwapResult(prev.repr) : null;
    if (fillPrev) {
      if (pending.pendingSwap.direction === "x-for-y") { pending.xBase -= fillPrev.in; pending.yBase += fillPrev.out; }
      else { pending.yBase -= fillPrev.in; pending.xBase += fillPrev.out; }
      pending.abortedSwaps = 0;
    } else {
      pending.abortedSwaps += 1;
    }
    delete pending.pendingSwap;
    savePending(pending, pendingPath);
  }
  if (pending.abortedSwaps >= READD_MAX_ABORTED_SWAPS) {
    return waitResult(`${pending.abortedSwaps} rebalance swaps failed in a row; not retrying until a human checks (delete ${pendingPath} to abandon)`);
  }
  let stNow = st;
  for (let i = 0; i <= READD_MAX_CHUNKS; i++) {
    stNow = (await readDlmmState(poolDef)) ?? stNow;
    let poolPrice: number;
    let refPrice: number | null = null;
    try {
      const active = (await readBinLiquidityStates(poolDef, stNow.coreAddress, stNow.initialPrice, stNow.binStep, [stNow.activeBinId])).get(stNow.activeBinId);
      if (!active) return waitResult("could not read the active-bin price");
      poolPrice = (Number(active.binPrice) / 1e8) * 10 ** (xTok.decimals - yTok.decimals); // Y per X
    } catch (err) {
      return waitResult(`pool read failed: ${briefError((err as Error).message)}`);
    }
    // The chunk cap is in USD; nextReaddStep takes it in Y units (Y is sBTC for stx-sbtc).
    let yUsd = 1;
    try {
      yUsd = await priceOfToken(yTok);
      refPrice = (await priceOfToken(xTok)) / yUsd;
    } catch {
      refPrice = null;
    }
    // Without a Y price there is no safe chunk size for a non-dollar Y; wait rather than guess.
    if (refPrice === null && !/usdc|usdh|usda|susd/i.test(yTok.asset)) return waitResult(`no ${yTok.asset} price for sizing the rebalance swap`);
    const step = nextReaddStep(pending.xBase, pending.yBase, poolPrice, refPrice, xTok.decimals, yTok.decimals, {
      slippageBps: REBALANCE_SLIPPAGE_BPS, maxDivergenceBps: REBALANCE_MAX_DIVERGENCE_BPS, chunkValueY: REBALANCE_CHUNK_VALUE_Y / yUsd,
    });
    if (step.kind === "wait") return waitResult(step.reason);
    if (step.kind === "add") break;
    if (i === READD_MAX_CHUNKS) return waitResult(`still not balanced after ${READD_MAX_CHUNKS} swaps this cycle`);

    const inTok = step.direction === "x-for-y" ? xTok : yTok;
    const sdesc = buildSwapSimple({ poolName: poolDef.name, xToken: xTok.principal, yToken: yTok.principal } as PoolRefs, step.direction, step.amountIn, step.minOut, { deadlineTime: Math.floor(Date.now() / 1000) + DEADLINE_SECS });
    const outTok = step.direction === "x-for-y" ? yTok : xTok;
    // Deny mode: the wallet's input to the pool and the pool's payout are the only movements.
    const spcs = [
      ...walletOutflowConditions(w.address, [{ key: dlmmTokenKey(inTok.principal, inTok.asset), max: step.amountIn }]),
      principalSendsGte(dlmmPoolPrincipal(poolDef.name), dlmmTokenKey(outTok.principal, outTok.asset), step.minOut),
    ];
    log(`  rebalance swap ${i + 1}: ${step.direction} ${Number(step.amountIn) / 10 ** inTok.decimals} ${inTok.asset || "STX"} (min out ${step.minOut})`);
    // The pending re-add is already saved (after the withdraw, and after each settled swap), so
    // stopping here leaves it for a safe resume once KILL is cleared.
    if (!cfg.force && isKilled()) return waitResult("kill switch engaged before rebalance swap");
    const snonce = await withRpc((baseUrl) => fetchNonce({ address: w.address, network: "mainnet", client: { baseUrl, fetch: hiroFetch(baseUrl) } }));
    const sr = await executeDescriptor(sdesc, { live: true, yesMainnet: true, senderKey: w.key, postConditions: spcs, deny: true, feeMicroStx: FEE_USTX, nonce: snonce });
    if (sr.txid) { pending.pendingSwap = { txid: sr.txid, direction: step.direction }; savePending(pending, pendingPath); }
    const sres = sr.txid ? await waitForTxResult(sr.txid, log) : { status: "no-txid" as string, repr: undefined };
    if (sres.status === "timeout") return waitResult(`rebalance swap ${sr.txid} not confirmed yet; it will be settled next cycle`);
    delete pending.pendingSwap;
    const fill = sres.status === "success" ? parseSwapResult(sres.repr) : null;
    if (!fill) {
      pending.abortedSwaps += 1;
      savePending(pending, pendingPath);
      return waitResult(`rebalance swap ${sres.status}`);
    }
    if (step.direction === "x-for-y") { pending.xBase -= fill.in; pending.yBase += fill.out; }
    else { pending.yBase -= fill.in; pending.xBase += fill.out; }
    pending.abortedSwaps = 0;
    savePending(pending, pendingPath);
  }

  // Balanced: re-add all of it, keeping 2% back for the pool's liquidity fee.
  const stAdd = (await readDlmmState(poolDef)) ?? stNow;
  log(`  re-add centered on active ${stAdd.activeBinId}: ${Number(pending.xBase) / xu} ${xTok.asset || "STX"} + ${Number(pending.yBase) / yu} ${yTok.asset}`);
  if (!cfg.force && isKilled()) return waitResult("kill switch engaged before re-add");
  const addTxid = await executeAdd(w, poolDef, stAdd, xTok, yTok, cfg, log, { xBase: pending.xBase - pending.xBase / 50n, yBase: pending.yBase - pending.yBase / 50n });
  const as = await waitForTx(addTxid, log);
  const outcome = recenterSequenceOutcome("success", as);
  if (!outcome.executed) return { ...waitResult(`re-add ${as}`), addTxid };
  clearPending(pendingPath);
  await recordDepositFromTx(addTxid, w.address, cfg.pair, log);
  // Capital moved by the resize goes into the basis, not the P&L (adjustBasisForRecenter).
  try {
    const after = await readUserPosition(poolDef, w.address);
    const prev = loadVenueBases(cfg.pair).dlmmBasis;
    if (prev) {
      const next = adjustBasisForRecenter(prev, pending.before, { x: Number(after.totalX) / xu, y: Number(after.totalY) / yu });
      setDlmmBasis(next, cfg.pair);
      log(`  basis adjusted for the resize: ${next.xQty} x + ${next.yQty} y`);
    }
  } catch (err) {
    log(`  (basis adjust skipped: ${(err as Error).message})`);
  }
  return { ...base, executed: true, addTxid, reason: "recentered" };
}
