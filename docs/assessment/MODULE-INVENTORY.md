# Module inventory

Baseline `690c5b0`, assessed 2026-11-03. The evidence is the code itself; doc comments were checked against it. The detailed per-module working notes are in [annex/A1-modules.md](annex/A1-modules.md).

**Test results verified in this assessment (run locally on 2026-11-03):**
- root `npm test`: **309 pass, 0 fail**;
- `tsc --noEmit`: clean;
- Clarinet: **127/127**;
- `npm audit` (root and clarinet): **0 vulnerabilities**.

All the tests are offline and pure by construction. **No broadcast, confirmation or orchestration path is exercised by any test.**

**Status legend:**
- **LIVE**: on the production path every cycle.
- **LIVE-GATED**: in the loop, sends only behind a flag.
- **PAPER**: runs in the loop but only journals.
- **DISABLED**: unreachable by constant or flag.
- **OPERATOR**: manual CLI.
- **RESEARCH**: analysis only.
- **LEGACY**: PoC spike, not used.

**Column meanings:**
- **Works?** — observed in production telemetry or on chain where possible. Otherwise UNKNOWN.
- **Deployed** — "VPS" means part of the code running on the agent host (deployed commit `d83988b`, which matches `main` for code).
- **Prod-ready** — fit to handle funds unattended at current caps.

## A. Off-chain agent

| Module | Purpose | Status | Tests | Works? | Integrated | Deployed | Prod-ready | Key gaps |
|---|---|---|---|---|---|---|---|---|
| `m1/agent-cli.ts` | Main loop / orchestrator | LIVE | **None** (not importable) | Yes: live samples every ~30 min, no gap >65 min since 2026-09-21 | Entrypoint | VPS | **Partial** | Drawdown baseline and XYK trade cap in memory (`:652,677`); no cycle watchdog |
| `m1/agent.ts` | Pure decision core, caps, live gates | LIVE | 54 | Yes | Yes | VPS | Yes, for its scope | Caps hardcoded (`:51-63`) |
| `m1/actions.ts` | XYK add/withdraw/swap tx builder and broadcast | LIVE | **None** directly | Yes: 44 successful mainnet txs in the pilot | Yes | VPS | **Partial** | Allow mode, caps only on the input leg (`:73`); broadcast bypasses failover (`:117`) |
| `m1/quotes.ts` | Read-only core quotes, slippage helpers | LIVE | Indirect | Yes | Yes | VPS | Partial | Min-out comes only from the RPC quote |
| `m1/safety.ts` | Kill switch, pool paused, divergence, drawdown, fail-closed | LIVE | `assessSafety` covered; `getExternalMid` not | Yes: 25 of 2000 samples `safe=false` | Yes | VPS | Partial | Single oracle, no staleness check, thresholds not configurable |
| `m1/nonce-safety.ts` | Mempool-aware nonce guard | LIVE | 5 | Yes | XYK, DLMM, flash | VPS | Yes | n/a |
| `m1/rpc.ts` | Read failover, timeout, Hiro key | LIVE | 7 | Yes | Reads only | VPS | Partial | Hot-path pool read and all broadcasts bypass it; logs URLs including tokens (`:87`) |
| `pool.ts` / `stacks.ts` | XYK reserves → mid | **LIVE**, though labelled "PoC-spike, superseded" | 3 (math only) | Yes | Yes | VPS | **No** | No failover, timeout or API key (`stacks.ts:61-68`) |
| `m1/wallet.ts` | `.env` loader, key or seed, balances | LIVE | **None** | Yes | Yes | VPS | Partial | No `.env` permission check |
| `m1/metrics.ts` | Telemetry, cost bases, capital flows, migrations | LIVE | 20 | Yes | Yes | VPS | **No** | `metrics.json` non-atomic; a corrupt file silently resets history (`:147-153,323`); 2000-sample cap drops the pilot window |
| `m1/publish.ts` | Gist mirror | LIVE | 5 | Yes: gist updated 2026-11-02 23:09Z | Yes | VPS | Partial | Classic PAT with `gist` scope (covers every gist) |
| `m1/journal.ts` | JSONL journal, healthcheck ping | LIVE | **None** | Yes (code); alert channel UNKNOWN | Yes | VPS | Partial | Write failures only warn |
| `m1/supervise.ts` | Keep-alive, circuit breaker | LIVE | 10 | Yes | Yes | VPS | Yes | Auto-clears; XYK has no broadcast fail-streak |
| `m1/ai/tune.ts` | LLM parameter proposals | LIVE if `OPENROUTER_API_KEY` set (production value UNKNOWN) | **None** | UNKNOWN | Yes | VPS | **No** | No timeout; NaN passes the clamp; can raise slippage to 3% |
| `m1/allocation.ts` | Regime allocation | DISABLED (default `static`) | 8 | n/a | Yes | VPS | n/a | Name collides with `capital-allocator.ts` |
| `m1/lvr.ts` | Realized vol, LVR model | LIVE (vol band) | 14 | Yes | Yes | VPS | Yes | n/a |
| `m1/experiment.ts` | Tight-band experiment | DISABLED | 8 | n/a | Yes | VPS | n/a | Non-atomic state |
| `m1/arb.ts`, `hedged-paper.ts`, `crosspool.ts`, `ststx-gap.ts`, `haven.ts` | Opportunity scans | PAPER | 4–8 each | Journal only | Yes | VPS | n/a | Extra RPC load every tick; `haven` status dated 2026-07-22 |
| `m1/dlmm-read.ts`, `dlmm-position.ts` | DLMM pool and position reads | LIVE (when DLMM on) | 4 / 6 (math only) | Yes | Yes | VPS | Partial | Token identity comes from the RPC, unpinned (`dlmm-read.ts:229-231`) |
| `m1/dlmm-write.ts`, `dlmm-execute.ts` | DLMM call descriptors, sign and broadcast | LIVE-GATED | 9 / 5 | Yes: Hiro shows `dlmm-liquidity-router-v-1-2` calls | Yes | VPS | Partial | Allow mode; withdraw has no post-conditions; broadcast bypasses failover |
| `m1/dlmm-recenter.ts` | Pure DLMM decisions, re-add planner | LIVE-GATED | 38 | Yes | Yes | VPS | Yes | n/a |
| `m1/dlmm-recenter-exec.ts` | DLMM orchestrator (withdraw, swaps, re-add, resume) | LIVE-GATED | **1** (width pin only) | Yes, with incident history (2026-09-11, 09-21, 10-27) | Yes | VPS | **No** | Riskiest untested code; withdraw min-out = 1; DefiLlama single source; `DLMM_MAX_TARGET_USD` default 250 also caps the re-add |
| `m1/dlmm-pending-state.ts`, `dlmm-failstreak-state.ts`, `dlmm-fees*.ts` | DLMM persistence, fees | LIVE | 2 / 5 / 4 | Yes | Yes | VPS | Partial | Failstreak file fails **open** on corruption (`:18-27`) |
| `m2/flash-rebalance*.ts`, `m1/flash-failstreak-state.ts` | Flash-loan rebalance | **DISABLED** (constant `false`) | 15 (pure), exec 0 | Demonstrated once (tx `1f826abe…`, 2026-07-18) | Imported, unreachable | VPS (dead) | n/a | Dead code; misleading `FLASH_LIVE` flag |
| `m1/key-rotation.ts` + `rotate-key-cli.ts` | Hot-key rotation | OPERATOR | 6 (plan); CLI 0 | Rehearsed on testnet 2026-10-30; **not run on mainnet** | Manual | Repo | Partial | **New key kept only on the server** (`rotate-key-cli.ts:18`); moves balances, not contract roles |
| `m1/narrow-key-cli.ts` | Seed phrase → single key in `.env` | OPERATOR | None | Run on VPS: UNKNOWN | Manual | Repo | Partial | Best-effort shred |
| `m1/owner-withdraw-cli.ts`, `capital-flow-cli.ts` | Owner flows with allow-list | OPERATOR | None | 4 flows recorded | Manual | Repo | Partial | Requires KILL (good) |
| `m1/dlmm-recenter-cli.ts`, `m2/presplit-cli.ts` | Manual DLMM and swap ops | OPERATOR | None | Used 2026-10-27 | Manual | Repo | **No** | Do **not** enforce KILL; nonce race with the live agent possible |
| `m1/vault-v2-cli.ts`, `vault-v2-multisig-cli.ts` | v2 deploy and ops, 2-of-3 signing | OPERATOR | None | Testnet only | Manual | Repo | **No** for mainnet | No commit pin or chain-id check; `initialize` defaults roles to the deployer; Allow mode |
| `m1/vault-cli.ts` | v1 ops | LEGACY (v1 retired) | None | n/a | n/a | n/a | n/a | Keep for v1 admin hand-off only |
| `m1/capital-allocator.ts` + CLI, `dlmm-width*` | Recommendation tools | RESEARCH / OPERATOR | 12 / 4 | n/a | No | n/a | n/a | n/a |
| `m2/pnl.ts` + CLI, `pilot-start-cli.ts` | P&L reporting | OPERATOR | 7 | n/a | No | n/a | n/a | Pilot window can no longer be rebuilt from `metrics.json` |
| `index.ts`, `mm.ts`, `bitflow.ts`, `feeYield.ts`, `yield/*` | PoC spike, yield scan | LEGACY / RESEARCH | None | `npm run spike` misprices the stableswap pool (ds-7ba.25) | No | No | n/a | Archive candidates |
| `smoke-cli`, `verify-write-cli`, `testnet-ping-cli`, `wallet-cli`, `cli.ts`, `safety-cli`, `lvr-cli`, `dlmm-cli`, `dlmm-smoke-cli` | Historical smoke and preflight tools | OPERATOR | None | Historical | No | n/a | n/a | `smoke-cli` claims Deny mode but uses Allow |

## B. Dashboard

| Module | Purpose | Status | Tests | Works? | Deployed | Prod-ready | Key gaps |
|---|---|---|---|---|---|---|---|
| `dashboard/index.html` | Public performance page | Live on Vercel; byte-identical to the repo | via pnl-math | Loads, data fresh | Vercel (`*.vercel.app`) | **Partial** | Uptime tile computes about 63% against a claimed 97.3%; trusts the gist for which wallet it shows; no CSP |
| `dashboard/pnl-math.js` | HODL / IL / APR maths | Live | 23 | Yes | Vercel | Yes | `.d.ts` maintained by hand |

## C. Contracts

| Contract | Purpose | Deployed | On-chain = repo | Tests | Prod-ready |
|---|---|---|---|---|---|
| `deepstack-vault.clar` + token (v1) | Single-admin vault | Mainnet, paused, 0 TVL | Identical | 35 + 11 + 25 audit | **Retired.** Admin is still the hot key |
| `deepstack-vault-v2.clar` + token | Epoch vault, multisig admin, timelock, write-off | **Testnet only** | Vault identical; token differs by design on the `impl-trait` line | 32 + 1 (5 seeded invariant runs) | **No.** See the gates in [PRODUCTION-READINESS.md](PRODUCTION-READINESS.md) |
| `deepstack-rebalance-receiver.clar` | FlashStack receiver | Mainnet, still whitelisted by FlashStack | Code identical, header differs | 14 | Route paused; old CLARITY_AUDIT #1 remains in immutable bytecode |

## D. Supporting assets

| Path | What | Notes |
|---|---|---|
| `clarinet/` | Simnet test harness (Vitest 4) | Only a simnet deployment plan; no testnet or mainnet plans |
| `deploy/` | systemd unit, `provision.sh`, `install.sh`, `watch.sh` | See [DEVOPS-INFRASTRUCTURE-ASSESSMENT.md](DEVOPS-INFRASTRUCTURE-ASSESSMENT.md) |
| `analysis/` | Two `.mjs` models for band design | Research; reproducible |
| `docs/` | 25 design, results and disclosure docs | Several stale or self-contradictory; see [TECHNICAL-DEBT.md](TECHNICAL-DEBT.md) |
| `.agents/skills/clarity-audit` | Third-party, documentation-only skill for coding agents | Not runtime |
| `.github/` | CI, Security (`npm audit` + CodeQL), Dependabot | CI does not gate deploys |
