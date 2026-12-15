// DLMM read-only adapter (step 1 of the concentrated-liquidity build — POST-PILOT, reads only).
//
// The DLMM venue (deployer SM1FKXG..., core SP1PFR4V...dlmm-core-v-1-1) is a bin-based
// concentrated-liquidity DEX — the venue the aibtcdev agents market-make. This module READS
// its state: active bin, bin step, token pair, fee config, and local liquidity depth around
// the price. No capital, no writes, off the hot path, never throws — the same discipline as
// ststx-gap.ts. It is the safe foundation the eventual bin-aware position/rebalance layer
// builds on; the swap/mint write path (through the separate core) is deliberately NOT here yet.
//
// Verified on-chain 2026-07-24: get-pool-for-swap returns
//   { active-bin-id int, bin-step uint, core-address principal, initial-price uint,
//     x-token principal, y-token principal, protocol-fee/provider-fee/variable-fee uint, ... }
// get-bin-balances(id) returns { bin-shares uint, x-balance uint, y-balance uint }.

import { fetchCallReadOnlyFunction, cvToJSON, Cl } from "@stacks/transactions";
import { withRpc, hiroFetch } from "./rpc.js";

const DEPLOYER = "SM1FKXGNZJWSTWDWXQZJNF7B5TV5ZB235JTCXYXKD";

// The DLMM core stores bin balances in a UINT-keyed map but exposes the active bin as a SIGNED
// int relative to the pool's centre. Verified from the core source (SP1PFR4V…dlmm-core-v-1-1):
//   uint_key = signed_bin_id + CENTER_BIN_ID,  CENTER_BIN_ID = NUM_OF_BINS / 2 = 1001 / 2 = 500.
// EVERY bin read must convert signed→uint via +500 — including above-anchor pools. (An earlier
// version treated the signed id as a direct uint key and was silently reading dust bins ~450
// positions from the real position; this is the fix.) Valid bins are signed [-500, 500].
const CENTER_BIN_ID = 500;
const MAX_BIN_KEY = 1000; // NUM_OF_BINS - 1

/** Convert a signed bin id (as get-active-bin-id returns) to the uint key get-bin-balances wants. */
export function binUintKey(signedBinId: number): number {
  return signedBinId + CENTER_BIN_ID;
}

/** Inverse of binUintKey: the signed bin id for a uint map key (e.g. as get-user-bins returns). */
export function binSignedId(uintKey: number): number {
  return uintKey - CENTER_BIN_ID;
}

// What the plain readers below need: they read by contract name and never use the pin, so an
// unpinned candidate pool (pool-watch-cli) can be read too. Pinned paths check pinMismatch.
export type DlmmPoolRef = Pick<DlmmPool, "key" | "name">;

export interface DlmmPool {
  key: string; // short label
  name: string; // contract name under DEPLOYER
  pin: DlmmPin;
}

// What the pool's tokens and core MUST be (C4 / DSA-10). These used to come only from RPC
// (get-pool-for-swap, the token's contract interface and get-decimals), and they become trait
// arguments, post-condition targets and the decimals behind USD sizing, so a compromised or
// misconfigured endpoint could substitute them. recenterOnce and the DLMM valuation skip the
// cycle when the RPC-reported values differ (pinMismatch). Asset "" is the native-STX facade,
// which has no SIP-010 asset. Values verified on mainnet 2026-11-03 (api.mainnet.hiro.so).
export interface DlmmPin {
  xToken: string;
  yToken: string;
  coreAddress: string;
  xAsset: string;
  yAsset: string;
  xDecimals: number;
  yDecimals: number;
}

const CORE = "SP1PFR4V08H1RAZXREBGFFQ59WB739XM8VVGTFSEA.dlmm-core-v-1-1";
const STX_T = { token: "SM1793C4R5PZ4NS4VQ4WMP7SKKYVH8JZEWSZ9HCCR.token-stx-v-1-2", asset: "", decimals: 6 };
const STSTX_T = { token: "SP4SZE494VC2YC5JYG7AYFQ44F5Q4PYV7DVMDPBG.ststx-token", asset: "ststx", decimals: 6 };
const USDCX_T = { token: "SP120SBRBQJ00MCWS7TM5R8WJNTTKD5K0HFRC2CNE.usdcx", asset: "usdcx-token", decimals: 6 };
const SBTC_T = { token: "SM3VDXK3WZZSA84XXFKAFAF15NNZX32CTSG82JFQ4.sbtc-token", asset: "sbtc-token", decimals: 8 };
const pinOf = (x: typeof STX_T, y: typeof STX_T): DlmmPin => ({
  xToken: x.token, yToken: y.token, coreAddress: CORE, xAsset: x.asset, yAsset: y.asset, xDecimals: x.decimals, yDecimals: y.decimals,
});

/**
 * null when the RPC-reported pool state (and, if given, the resolved token metadata) matches the
 * pool's pin; otherwise a description of every difference. Pure.
 */
export function pinMismatch(
  pool: DlmmPool,
  st: { xToken: string; yToken: string; coreAddress: string },
  x?: { principal: string; asset: string; decimals: number },
  y?: { principal: string; asset: string; decimals: number },
): string | null {
  const p = pool.pin;
  const bad: string[] = [];
  const cmp = (what: string, got: unknown, want: unknown) => {
    if (got !== want) bad.push(`${what} ${String(got)} != pinned ${String(want)}`);
  };
  cmp("x-token", st.xToken, p.xToken);
  cmp("y-token", st.yToken, p.yToken);
  cmp("core", st.coreAddress, p.coreAddress);
  if (x) {
    cmp("x-token", x.principal, p.xToken);
    cmp("x asset", x.asset, p.xAsset);
    cmp("x decimals", x.decimals, p.xDecimals);
  }
  if (y) {
    cmp("y-token", y.principal, p.yToken);
    cmp("y asset", y.asset, p.yAsset);
    cmp("y decimals", y.decimals, p.yDecimals);
  }
  return bad.length ? `${pool.key}: ${bad.join("; ")}` : null;
}

// The pools that matter to DeepStack (see the private venue map). stSTX-STX is the lowest-IL
// pair on Stacks; STX-USDCx is the haven-rotation destination; sBTC-USDCx is the clean-oracle
// stablecoin pair (the concentrated analog of the current sBTC-STX home).
export const DLMM_POOLS: readonly DlmmPool[] = [
  { key: "ststx-stx", name: "dlmm-pool-ststx-stx-v-1-bps-1", pin: pinOf(STSTX_T, STX_T) },
  { key: "stx-usdcx", name: "dlmm-pool-stx-usdcx-v-2-bps-10", pin: pinOf(STX_T, USDCX_T) },
  { key: "sbtc-usdcx", name: "dlmm-pool-sbtc-usdcx-v-1-bps-10", pin: pinOf(SBTC_T, USDCX_T) },
  // The v-1 STX-USDCx pool is where STX-USDCx liquidity actually is (2026-10-27: active bin ~102,
  // ~60k STX + ~$23k USDCx within 5 bins). The v-2 pool above sat at the top edge of its range
  // (active bin 500, price 0.27 vs 0.30 market), and the attended swap refused it on the 3%
  // divergence guard. Used for converting STX to USDCx; not a position pair.
  { key: "stx-usdcx-v1", name: "dlmm-pool-stx-usdcx-v-1-bps-10", pin: pinOf(STX_T, USDCX_T) },
  // STX/sBTC, 15 bps bins: X is native STX (the token-stx facade), Y is sBTC, so neither leg is a
  // dollar. Candidate second position pair (DLMM_EXTRA_PAIRS); verified on mainnet 2026-11-12.
  { key: "stx-sbtc", name: "dlmm-pool-stx-sbtc-v-1-bps-15", pin: pinOf(STX_T, SBTC_T) },
] as const;

export interface DlmmState {
  pool: string;
  activeBinId: number;
  binStep: number; // basis points between adjacent bins (1 = 0.01%)
  xToken: string;
  yToken: string;
  coreAddress: string;
  binChangeCount: number; // lifetime recenters — an activity signal
  initialPrice: bigint; // the pool's price anchor (PRICE_SCALE_BPS = 1e8 fixed point) — get-bin-price needs it
  swapFeeBps?: number; // protocol + provider + variable fee, of FEE_SCALE_BPS = 10000 (the core's swap math)
}

export interface DlmmDepth {
  activeBinId: number;
  halfWindow: number;
  xTotal: bigint; // summed raw x-balance across [active-half, active+half]
  yTotal: bigint; // summed raw y-balance across the window
  binsWithLiquidity: number;
  binsSkipped: number; // bins outside the pool's valid [-500, 500] signed range (edge only)
}

/**
 * Relative price multiplier of a bin vs bin 0 in a liquidity-book AMM: (1 + step)^binId.
 * Pure, for tests and later sizing. NOTE: this is a RATIO relative to bin 0 — the absolute
 * token price also needs the pool's `initial-price` anchor and both tokens' decimals, which
 * is deliberately deferred until verified against a reference price. Do not size trades on
 * this alone yet.
 */
export function binPriceMultiplier(binId: number, binStepBps: number): number {
  return Math.pow(1 + binStepBps / 1e4, binId);
}

/** Sum raw x/y balances across a bin window — pure, split out for tests. */
export function sumBinWindow(
  bins: Array<{ x: bigint; y: bigint } | null>,
): { xTotal: bigint; yTotal: bigint; binsWithLiquidity: number } {
  let xTotal = 0n;
  let yTotal = 0n;
  let binsWithLiquidity = 0;
  for (const b of bins) {
    if (!b) continue;
    if (b.x > 0n || b.y > 0n) binsWithLiquidity += 1;
    xTotal += b.x;
    yTotal += b.y;
  }
  return { xTotal, yTotal, binsWithLiquidity };
}

async function callRead(pool: DlmmPoolRef, fn: string, args: any[] = []): Promise<any | null> {
  try {
    return cvToJSON(
      await withRpc((baseUrl) =>
        fetchCallReadOnlyFunction({
          contractAddress: DEPLOYER,
          contractName: pool.name,
          functionName: fn,
          functionArgs: args,
          network: "mainnet",
          client: { baseUrl, fetch: hiroFetch(baseUrl) },
          senderAddress: DEPLOYER,
        }),
      ),
    );
  } catch {
    return null;
  }
}

// Same shape as callRead, but against the CORE contract (st.coreAddress) rather than the pool —
// get-bin-price and the share-floor data vars live on the core, not the pool. THROWS on failure
// (unlike callRead's null-on-failure): callers here are sizing a real broadcast, and a silent
// null masquerading as "read this, got nothing" is exactly the class of bug the module header
// warns about for readUserPosition — loud failure beats a wrong min-dlp.
async function callCoreRead(coreAddress: string, fn: string, args: any[] = []): Promise<any> {
  const [addr, name] = coreAddress.split(".");
  return cvToJSON(
    await withRpc((baseUrl) =>
      fetchCallReadOnlyFunction({
        contractAddress: addr,
        contractName: name,
        functionName: fn,
        functionArgs: args,
        network: "mainnet",
        client: { baseUrl, fetch: hiroFetch(baseUrl) },
        senderAddress: addr,
      }),
    ),
  );
}

export interface BinLiquidityState {
  xBalance: bigint;
  yBalance: bigint;
  binShares: bigint;
  binPrice: bigint; // y per x, scaled by PRICE_SCALE_BPS (1e8) — the core's own fixed-point convention
}

/**
 * Live per-bin state for exactly the bins a deposit is about to touch — the input
 * expectedDlp() (dlmm-recenter.ts) needs to size a REAL min-dlp per bin instead of one flat
 * guess for the whole multi-position add. THROWS if any requested bin can't be read (rather
 * than silently sizing off an incomplete set): an add that goes out with wrong min-dlp values
 * for bins we couldn't see is worse than one skipped cycle.
 */
export async function readBinLiquidityStates(
  pool: DlmmPool,
  coreAddress: string,
  initialPrice: bigint,
  binStep: number,
  bins: number[],
): Promise<Map<number, BinLiquidityState>> {
  const out = new Map<number, BinLiquidityState>();
  for (const signedBin of bins) {
    const key = binUintKey(signedBin);
    if (key < 0 || key > MAX_BIN_KEY) throw new Error(`bin ${signedBin} outside the pool's valid range`);
    const [bal, pr] = await Promise.all([
      callRead(pool, "get-bin-balances", [Cl.uint(key)]),
      callCoreRead(coreAddress, "get-bin-price", [Cl.uint(initialPrice), Cl.uint(binStep), Cl.int(signedBin)]),
    ]);
    const v = bal?.value?.value;
    const price = pr?.value?.value;
    if (!v || price == null) throw new Error(`could not read live state for bin ${signedBin}`);
    out.set(signedBin, {
      xBalance: BigInt(v["x-balance"]?.value ?? 0),
      yBalance: BigInt(v["y-balance"]?.value ?? 0),
      binShares: BigInt(v["bin-shares"]?.value ?? 0),
      binPrice: BigInt(price),
    });
  }
  return out;
}

/**
 * Each bin's price (y per x in base units, scaled by 1e8: the core's get-bin-price). A bin's price
 * never changes, so callers read it once and keep it. THROWS if any bin can't be read.
 */
export async function readBinPrices(coreAddress: string, initialPrice: bigint, binStep: number, bins: number[]): Promise<Map<number, bigint>> {
  const out = new Map<number, bigint>();
  for (const signedBin of bins) {
    const pr = await callCoreRead(coreAddress, "get-bin-price", [Cl.uint(initialPrice), Cl.uint(binStep), Cl.int(signedBin)]);
    const price = pr?.value?.value;
    if (price == null) throw new Error(`could not read the price of bin ${signedBin}`);
    out.set(signedBin, BigInt(price));
  }
  return out;
}

/**
 * The core's live minimum-bin-shares / minimum-burnt-shares data-vars — read, never hardcoded,
 * since they're admin-settable and expectedDlp() must match whatever the core enforces today.
 */
export async function readShareFloors(coreAddress: string): Promise<{ minBinShares: bigint; minBurntShares: bigint }> {
  const [minBin, minBurnt] = await Promise.all([
    callCoreRead(coreAddress, "get-minimum-bin-shares"),
    callCoreRead(coreAddress, "get-minimum-burnt-shares"),
  ]);
  const a = minBin?.value?.value, b = minBurnt?.value?.value;
  if (a == null || b == null) throw new Error("could not read the core's share-floor settings");
  return { minBinShares: BigInt(a), minBurntShares: BigInt(b) };
}

/** Read the pool's swap-facing state: active bin, step, tokens, core, and activity. */
export async function readDlmmState(pool: DlmmPoolRef): Promise<DlmmState | null> {
  const j = await callRead(pool, "get-pool-for-swap", [Cl.bool(true)]);
  const t = j?.value?.value;
  if (!t) return null;
  const fees = await callRead(pool, "get-variable-fees-data");
  const changeCount = Number(fees?.value?.value?.["bin-change-count"]?.value ?? 0);
  return {
    pool: pool.key,
    activeBinId: Number(t["active-bin-id"]?.value),
    binStep: Number(t["bin-step"]?.value),
    xToken: String(t["x-token"]?.value ?? ""),
    yToken: String(t["y-token"]?.value ?? ""),
    coreAddress: String(t["core-address"]?.value ?? ""),
    binChangeCount: changeCount,
    initialPrice: BigInt(t["initial-price"]?.value ?? 0),
    swapFeeBps: Number(t["protocol-fee"]?.value ?? NaN) + Number(t["provider-fee"]?.value ?? NaN) + Number(t["variable-fee"]?.value ?? NaN),
  };
}

/** Sum liquidity across a window of bins centred on the active bin. */
export async function readLocalDepth(pool: DlmmPoolRef, activeBinId: number, halfWindow = 10): Promise<DlmmDepth> {
  const bins: Array<{ x: bigint; y: bigint } | null> = [];
  let binsSkipped = 0;
  for (let signedId = activeBinId - halfWindow; signedId <= activeBinId + halfWindow; signedId++) {
    const key = binUintKey(signedId);
    if (key < 0 || key > MAX_BIN_KEY) {
      // Outside the pool's 1001-bin range (signed [-500, 500]) — no such bin exists.
      binsSkipped += 1;
      bins.push(null);
      continue;
    }
    const j = await callRead(pool, "get-bin-balances", [Cl.uint(key)]);
    const v = j?.value?.value;
    if (!v) {
      bins.push(null);
      continue;
    }
    bins.push({ x: BigInt(v["x-balance"]?.value ?? 0), y: BigInt(v["y-balance"]?.value ?? 0) });
  }
  const { xTotal, yTotal, binsWithLiquidity } = sumBinWindow(bins);
  return { activeBinId, halfWindow, xTotal, yTotal, binsWithLiquidity, binsSkipped };
}

export interface DlmmScanRow {
  pool: string;
  state: DlmmState | null;
  depth: DlmmDepth | null;
}

/** Read state + local depth for every target pool. Never throws; nulls where a read failed. */
export async function scanDlmm(halfWindow = 10): Promise<DlmmScanRow[]> {
  const out: DlmmScanRow[] = [];
  for (const pool of DLMM_POOLS) {
    const state = await readDlmmState(pool);
    const depth = state ? await readLocalDepth(pool, state.activeBinId, halfWindow) : null;
    out.push({ pool: pool.key, state, depth });
  }
  return out;
}
