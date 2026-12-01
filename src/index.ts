// PoC spike entry point — historical, superseded by src/m1/ for anything live.
// Kept for reference only; nothing under src/m1/ imports from this file. Picks the deepest
// "BTC-flavoured" Bitflow XYK pool and prices it with pool.ts's constant-product math.
// Other pool types (stableswaps) are skipped, since that math is only correct for XYK
// (see isXykPool in pool.ts).
//
// Demonstrates, end to end, the read-and-decide loop the live agent is built on:
//   1. Pull LIVE Bitflow pools (real liquidity/price data, no API key).
//   2. Surface the BTC-flavoured pools — our thesis target (idle sBTC needs depth).
//   3. Introspect a pool's Clarity contract on-chain (list its read-only fns,
//      and call a no-arg reader if one exists) — proving on-chain capability.
//   4. Run the deterministic MM core to emit a concrete quote + LP range.
//
// Run: npm install && npm run spike

import { config } from "./config.js";
import {
  fetchTickers,
  topPoolsByLiquidity,
  filterByHints,
  type Ticker,
} from "./bitflow.js";
import { getReadOnlyFunctions } from "./stacks.js";
import { getPoolState, isXykPool } from "./pool.js";
import { yieldScenarios } from "./feeYield.js";
import { computeQuote } from "./mm.js";
import { BTC_HINTS } from "./config.js";

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });

async function main() {
  console.log("=== Stacks Liquidity Agent — PoC spike ===\n");

  // 1. LIVE pools
  const tickers = await fetchTickers();
  console.log(`Fetched ${tickers.length} live Bitflow pools.\n`);

  // 2. Top pools + BTC-flavoured subset (the thesis target)
  console.log("Top pools by USD liquidity:");
  for (const t of topPoolsByLiquidity(tickers)) {
    console.log(`  ${usd(t.liquidity_in_usd).padStart(14)}  ${t.ticker_id}`);
  }

  const btcPools = filterByHints(tickers, BTC_HINTS).sort(
    (a, b) => b.liquidity_in_usd - a.liquidity_in_usd,
  );
  console.log(`\nBTC-flavoured pools (our target): ${btcPools.length}`);
  for (const t of btcPools) {
    console.log(`  ${usd(t.liquidity_in_usd).padStart(14)}  ${t.pool_id}`);
  }

  // 3. On-chain reserves of the deepest target XYK pool (mid from constant-product; a
  // stableswap would be mispriced by that math, so it is skipped, never priced)
  const xyk = (ts: Ticker[]) => ts.filter((t) => isXykPool(t.pool_id));
  const target: Ticker | undefined = xyk(btcPools)[0] ?? xyk(topPoolsByLiquidity(tickers))[0];
  let mid = 1.0;
  if (target) {
    console.log(`\nReading on-chain state: ${target.pool_id}`);
    try {
      const readers = await getReadOnlyFunctions(target.pool_id);
      console.log(`  read-only fns: ${readers.map((f) => f.name).join(", ")}`);

      const pool = await getPoolState(target.pool_id);
      mid = pool.midXinY;
      const sym = pool.poolSymbol.split("-");
      const xSym = sym[0] ?? "X";
      const ySym = sym[1] ?? "Y";
      console.log(`  pool ${pool.poolSymbol}  (fee ${pool.feeBps} bps)`);
      console.log(`  reserves: ${pool.xReserve.toLocaleString()} ${xSym}  +  ${pool.yReserve.toLocaleString()} ${ySym}`);
      console.log(`  AMM mid (on-chain): 1 ${xSym} = ${mid.toLocaleString()} ${ySym}`);

      // Projected LP fee yield (LPs earn the provider portion of the fee).
      const tvlUsd = target.liquidity_in_usd;
      console.log(
        `\n  Projected LP yield on ${pool.poolSymbol} ` +
          `(TVL ${usd(tvlUsd)}, ${pool.providerFeeBps} bps to LPs):`,
      );
      console.log("    daily turnover    daily volume      LP fees/day      APR");
      for (const s of yieldScenarios(tvlUsd, pool.providerFeeBps)) {
        const row = [
          `${(s.turnover * 100).toFixed(0)}%`.padStart(12),
          usd(s.dailyVolumeUsd).padStart(16),
          usd(s.dailyFeesUsd).padStart(16),
          `${s.aprPct.toFixed(1)}%`.padStart(11),
        ].join("  ");
        console.log(`    ${row}`);
      }
    } catch (err) {
      console.log(`  (on-chain read skipped: ${(err as Error).message})`);
    }
  }

  // 4. Deterministic MM decision around the on-chain mid
  const quote = computeQuote({
    mid,
    spreadBps: config.targetSpreadBps,
    rangeBps: config.lpRangeBps,
  });
  console.log("\nDeterministic MM decision (params the AI layer would tune):");
  console.log(JSON.stringify(quote, null, 2));
}

main().catch((err) => {
  console.error("spike failed:", err);
  process.exit(1);
});
