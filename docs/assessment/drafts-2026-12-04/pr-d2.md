**Behaviour change (monitoring only, nothing gated):** at the end of every cycle the agent counts its Stacks API requests and 429s over the trailing 60 s (`src/m1/rpc-budget.ts`). Over 80% of the per-minute budget — or **any** HTTP 429 — it journals `rpc-budget` with the counts and pings the healthcheck fail. Trading is unaffected: the check runs after the cycle's work, and a provider that actually runs out already fails cycles closed through the existing paths. Roadmap D2; the second half (caps vs book size) is `docs/RPC_BUDGET.md`.

**Why:** the spend was unmeasured — the first sign of rate-limit trouble was reads failing closed (the August 429 incident: 18 of 51 position-bin reads dropped, 860ae66). The DLMM position read is 1 + 2×bins calls, so spend grows with the strategy; the alert makes that growth visible before it bites.

**Design notes**
- The counted set is defined by the instrumented points — `hiroFetch` (every `withRpc` read and every broadcast), `latestBlock`, the nonce gate — which together carry exactly the Stacks API traffic. Third-party fetches (price references, ticker, OpenRouter, healthcheck) don't share the Hiro budget and aren't counted.
- Budget default follows the key: 900/min with `HIRO_API_KEY`, else 50 (Hiro's published limits, rpc.ts header). `RPC_BUDGET_PER_MIN` / `RPC_BUDGET_ALERT_PCT` override; both documented in `docs/ENV_REFERENCE.md` (the B2 test enforces it — it caught these two).
- Any 429 alerts at any count: the counter is per process, so a 429 can mean *another* process on the same key pushed combined spend over — the one signal this process can't see coming.
- A misconfigured budget alerts as misconfigured rather than failing silent (the R3-2 lesson).
- Expected merge collision with #128: both touch the `pingHealthcheck(...)` line and nearby declarations; trivial either order.

**Caps vs book (measured 2026-12-04, read-only; script in the doc):** XYK $50.7k TVL, DLMM ±3-bin depth ≈ $2.5k. No cap needs changing: every per-swap cap is far inside its slippage tolerance, the XYK position is 1.2% of pool vs the 2% cap, and the DLMM local-share cap (10% of ±width depth) is the one that bites first — by design it skips rather than forces.

**Tests**
- `rpc-budget.test.ts`: 8 unit tests (window pruning with an injected clock, 429-only counting, thresholds, env derivation, misconfiguration).
- 2 harness tests in `agent-cli.test.ts`: over-threshold usage journals the reason and pings fail *without stopping the trade*; a quiet cycle under the default budget stays silent. The harness fake fetch now feeds the real counter; `resetHarness` resets it.
- `npm test` 600/600 (590 before), `npm run typecheck` clean, `cd clarinet && npm test` 127/127.

**Acceptance drill on the host** (from the doc): one cycle with `RPC_BUDGET_PER_MIN=1` must journal the `rpc-budget` line with the cycle's real request count and ping fail.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
