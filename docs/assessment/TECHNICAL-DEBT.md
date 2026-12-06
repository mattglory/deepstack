# Technical debt

Baseline `690c5b0`. Items are ranked by operational risk first and cleanup value second. Security-relevant debt is cross-referenced to the [risk register](RISK-REGISTER.md); the rest is tracked as DSA-31 in Beads.

## 1. Debt that carries operational risk

| # | Item | Evidence | Why it matters | DSA |
|---|---|---|---|---|
| TD-1 | `pool.ts` / `stacks.ts` are labelled "PoC-spike, superseded" but sit on the hot path every tick, with no failover, timeout or API key | `pool.ts:7-13`; `stacks.ts:61-68`; `agent-cli.ts:14,214` | A mislabel hides the most important failover gap | 08 |
| TD-2 | Broadcasts use the SDK default endpoint | `actions.ts:117`; `dlmm-execute.ts:75`; `flash-rebalance-exec.ts:107,136` | A Hiro outage stops all sends | 08 |
| TD-3 | `metrics.json` non-atomic and resets on corruption, while every other state file is atomic | `metrics.ts:147-153,323,353,386,410` | Silent loss of baseline and bases | 13 |
| TD-4 | Risk state split between disk (DLMM, flash) and memory (XYK trades, drawdown baseline) | `agent-cli.ts:652,677` | Restart re-arms limits | 07 |
| TD-5 | `agent-cli.ts` is 914 lines with module-level mutable state and runs `main()` on import | `agent-cli.ts:911` | Untestable orchestrator | 14 |
| TD-6 | `dlmm-recenter-exec.ts` is a ≈600-line orchestrator with essentially no tests | n/a | Riskiest code, least tested | 14 |
| TD-7 | Two price oracles (CoinGecko, DefiLlama) with no fallback and no cross-check | `safety.ts:35`; `dlmm-recenter-exec.ts:138-150` | Inconsistent views of price | 11 |
| TD-8 | `DLMM_MAX_TARGET_USD` default 250 also caps the *re-add*, so a larger position shrinks on recenter unless the env var is set | `dlmm-recenter-exec.ts:257` | Silent capital idling; config trap | 22 |
| TD-9 | About 60 environment variables are undocumented; `.env.example` still leads with spike variables | `.env.example` | Production config is unreproducible | 22 |
| TD-10 | Safety computed once per tick but reused across a multi-minute XYK + DLMM sequence | `agent-cli.ts:755`; `dlmm-recenter-exec.ts:180-199` | Stale gate | 11 / 27 |
| TD-11 | `withRpc`'s timeout does not abort the underlying fetch | `rpc.ts:57-71` | Leaked sockets under a hang | 08 |
| TD-12 | Heavy per-tick RPC load: DLMM position ~2 calls per bin, stSTX scan ~6, repeated `/balances`, `get-decimals` every tick | annex A1 §7.14 | Caused a quota incident (2026-09-15) | 08 |

## 2. Dead, duplicated or misleading code

| # | Item | Evidence | Recommendation |
|---|---|---|---|
| TD-13 | Flash route unreachable (`FLASH_RECEIVER_ADDS_CAPACITY = false`); `FLASH_LIVE` looks like a switch but is not one | `agent.ts:342`; `.env.example` | Remove from the live loop or document it as retired; delete or label `flash-failstreak` state |
| TD-14 | `waitForTx` implemented 4×, with different poll budgets; two omit the Hiro key | `agent-cli.ts:79`; `dlmm-recenter-exec.ts:160,180`; `flash-rebalance-exec.ts:42`; `presplit-cli.ts:35` | One shared helper via `withRpc` |
| TD-15 | `ftBalance` duplicated; DLMM `DEPLOYER` constant ×3; `FLASH_FEE_BPS` ×3; failstreak modules copy-pasted; two different `decideAllocation` functions | annex A1 §7.10 | Consolidate |
| TD-16 | Money-relevant magic numbers in code, not config: caps, safety thresholds 500/1500 bps, fees, 100 STX gas reserve, experiment fee hardcoded at 0.5% | `agent.ts:51-63`; `safety.ts:63-65`; `agent-cli.ts:577` | Central constants file; document them |
| TD-17 | `smoke-cli` says Deny mode, uses Allow | `smoke-cli.ts:8,124`; `actions.ts:73` | Fix the comment and message |
| TD-18 | Legacy spike in `src/` (`index.ts`, `mm.ts`, `bitflow.ts`, `feeYield.ts`, `yield/*`); `npm run spike` misprices the stableswap pool | ds-7ba.25 | Move to `legacy/` or delete; keep `pool.ts`'s live function and rename it |
| TD-19 | `vault-cli.ts` (v1) superseded | n/a | Keep only for the v1 admin hand-off, then archive |
| TD-20 | Paper modules (`arb`, `hedged-paper`, `crosspool`, `ststx-gap`, `haven`) run every tick and add RPC load | `agent-cli.ts:326-349,779-860` | Gate them behind a flag or a slower cadence |

## 3. Documentation debt

| # | Item | Evidence | Beads |
|---|---|---|---|
| TD-21 | `IMPLEMENTATION_NOTES.md:29,81` say "15 tests" (309 actual) | n/a | ds-7ba.25 |
| TD-22 | `agent-cli.ts:7` claims "per-tx confirmation" (none) | n/a | ds-7ba.25 |
| TD-23 | `FLASH_REBALANCE.md` status sections contradict item 4 | `:7,76,90,134` | ds-7ba.19 |
| TD-24 | `CLARITY_AUDIT_VAULT.md` says "NOT YET DEPLOYED" and "PASS/LOW"; `VAULT_MAINNET_DEPLOY.md` runbook txids empty; all vault docs are v1-only | n/a | ds-xcr.12 |
| TD-25 | `VENUE_PLAN.md:49,96` and `VENUE_VETTING.md:71` mark HODLMM as gated (it has been live since August) | n/a | DSA-31 |
| TD-26 | `PILOT_RESULTS.md:78` "one real incident" against `:162` "Four" | n/a | DSA-21 |
| TD-27 | `PILOT_DEPLOY.md` "open issues before 1 September" section, "seed phrase on this box", and "no rotation schedule during the pilot" are stale; `install.sh:61` gives the wrong unit name | n/a | DSA-23 / 31 |
| TD-28 | The unit file calls `--max-trades` a LIFETIME cap | `deepstack-agent.service:35` | ds-7ba.21 |
| TD-29 | README: kill switch "instantly", failure-streak stop implied for all venues, AI "never less" | `README.md:54-55` | DSA-21 |
| TD-30 | `WHITEPAPER.md:255` roadmap still says DLMM is "next" | n/a | DSA-31 |
| TD-31 | `watch.sh` usage line omits `report`, `sync` and `pilot-start` | `watch.sh:60` | DSA-31 |

## 4. Process debt

- GitHub issues #1–10 were closed although #6 (trade ceiling) and #8 (journal dir) are still only partly resolved at HEAD.
- 177 direct pushes to `main` before 2026-10-12. Since then everything has gone through PRs, but they are self-merged.
- No tags or releases, so "the reviewed version" cannot be named.
- Beads holds the real backlog but is local-only.
