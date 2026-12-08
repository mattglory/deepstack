# RPC budget and trading caps (D2)

Two halves of roadmap item D2: what the agent spends against its RPC provider's rate limit and
how that is alerted on (`src/m1/rpc-budget.ts`), and a review of the trading caps against the
liquidity actually available (the "book size"). Numbers measured 2026-12-04; reproduction
commands at the bottom.

## 1. The budget

Hiro's rate limit is **50 requests/min unauthenticated** and **900/min with an API key**
(`HIRO_API_KEY`), shared across every endpoint and across every process on the same key or IP
(`src/m1/rpc.ts` header). The fallback endpoint (`STACKS_API_FALLBACKS`) has its own plan; the
default budget assumes Hiro.

What one 30-minute cycle spends (the counted set is exactly the Stacks API traffic: every
`hiroFetch` read and broadcast, the latest-block read and the nonce gate — third-party price and
ticker fetches do not share the Hiro budget and are not counted):

| Cycle shape | Stacks API calls in the burst | vs 50/min (no key) | vs 900/min (key) |
|---|---|---|---|
| Today: XYK only, DLMM position empty | ~20–25 | ~50% — fine | ~3% |
| DLMM position of N bins | ~20 + (1 + 2×N) | over at N ≥ 15 | 14% at N = 51 |
| August 2026: 51-bin position | ~120–130 | **over every cycle** (the August 429 incident, fix 860ae66) | fine |

The DLMM position read dominates: `readUserPosition` is 1 call for the bin list plus 2 per bin
(`src/m1/dlmm-position.ts`). The bin count grows with the position's width, so the spend grows
with the strategy — the alert exists so that growth is seen before reads start failing closed.

## 2. The alert

At the end of every cycle the agent counts the trailing 60 s of Stacks API requests and 429
responses (`rpc-budget.ts`), and alerts when either trips:

- **any HTTP 429**, at any count — the counter is per process, so a 429 can mean *another*
  process on the same key (a manual CLI, the watcher) pushed the combined spend over; that is
  the one signal this process cannot see coming;
- **requests ≥ `RPC_BUDGET_ALERT_PCT`% (default 80) of `RPC_BUDGET_PER_MIN`** (default 900 with
  `HIRO_API_KEY`, else 50 — set it to the provider plan's limit otherwise).

An alert is a console warning, a `rpc-budget` journal line with the counts, and a failed
healthcheck ping that cycle. It is attention, not a gate: trading already happened, and a
provider that actually runs out fails reads, which fail cycles closed through the existing
paths. A misconfigured budget (`RPC_BUDGET_PER_MIN=abc`) alerts as misconfigured rather than
failing silent (the R3-2 lesson).

Acceptance drill on the host: run one cycle with `RPC_BUDGET_PER_MIN=1` — the journal must show
the `rpc-budget` line with the cycle's real request count, and the healthcheck must ping fail.

## 3. Caps vs book size (measured 2026-12-04, block ~9.64M)

Book: XYK sBTC/STX reserves **0.5099 sBTC + 118,222 STX** (~$50.7k TVL at the agent's reference
prices, sBTC ≈ $49.6k, STX ≈ $0.215). DLMM sBTC/USDCx local depth around active bin −301:
**≈ $2.5k within ±3 bins**, ≈ $42k within ±10 (x-heavy further out).

| Cap | Value | Book size | Worst case | Verdict |
|---|---|---|---|---|
| `MAX_POOL_SHARE_BPS` (XYK position) | 2% of pool | $50.7k TVL | position ≤ ~$1,014; current ~$610 (1.2%) | sound |
| `maxSwapYBase` (per XYK swap) | 50 STX | 118,222 STX reserve | ~0.04% price impact + 0.3% fee, vs 1% slippage tolerance | sound |
| `maxSwapXBase` (per XYK swap) | 0.0015 sBTC (~$74) | 0.5099 sBTC reserve | ~0.3% impact, vs 1% tolerance | sound |
| `maxAddXBase` (per LP add) | 0.0003 sBTC (~$15) | — | dust-sized steps | sound |
| `DLMM_MAX_TARGET_USD` | $250 | ±3-bin depth ≈ $2.5k | ~10% of local depth | binds together with the share cap |
| `DLMM_MAX_POOL_SHARE_BPS` | 10% of local depth | ±3-bin depth ≈ $2.5k | skips the add when the book thins below ~$2.5k | sound; this is the cap that bites first |
| `FLASH_MAX_SWAP_Y_BASE` | 150 STX | 118,222 STX reserve | ~0.13% impact (path paused) | sound |
| `DLMM_REBALANCE_MAX_DIVERGENCE_BPS` | 3% min-out tolerance | — | bounds a recenter's in-pool swap | sound |

No cap needs changing today. Two things to watch: the DLMM share cap is measured against local
depth within the position's own width, so a thinner book shrinks what the DLMM may do (by
design — it skips, it does not force); and every per-swap cap is far inside its slippage
tolerance, so a cap change is a strategy decision, not a safety one.

Re-review when: the book size changes materially (an order of magnitude), a cap or the position
width changes, `HIRO_API_KEY` is added or removed, or a second process starts sharing the key.

## 4. Reproduce

The book numbers above come from read-only mainnet calls (no key, nothing broadcast). Save as
`book-size.ts` in the repo root and run `npx tsx book-size.ts`:

```ts
import { DLMM_POOLS, readDlmmState, readLocalDepth } from "./src/m1/dlmm-read.js";
import { getPoolState } from "./src/pool.js";
import { activePool, contractId } from "./src/m1/contracts.js";

const xyk = activePool();
const st = await getPoolState(contractId(xyk.pool));
console.log("XYK reserves (base units):", st.xReserve, st.yReserve, "mid", st.midXinY);

const pool = DLMM_POOLS.find((p) => p.key === "sbtc-usdcx")!;
const dl = await readDlmmState(pool);
for (const w of [3, 10]) {
  const d = await readLocalDepth(pool, dl.activeBinId, w);
  console.log(`local depth +/-${w} bins (base units): x`, d.xTotal.toString(), "y", d.yTotal.toString());
}
```

The agent's own view is in the telemetry gist (`poolX`/`poolY`, `lpValueY`, `dlmmValueY` per
sample). The alert drill: one cycle with `RPC_BUDGET_PER_MIN=1` must journal the `rpc-budget`
line with the cycle's real request count and ping the healthcheck fail (section 2).
