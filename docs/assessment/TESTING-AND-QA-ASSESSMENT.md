# Testing and QA assessment

Baseline `690c5b0`. All results below were run locally on 2026-11-03 against a clean `npm ci`.

| Suite | Command | Result |
|---|---|---|
| Root unit tests (node:test via tsx) | `npm test` | **309 pass / 0 fail / 0 skipped**, ~9 s |
| Typecheck | `npx tsc --noEmit` | Clean |
| Contract tests (Clarinet simnet + Vitest 4) | `cd clarinet && npx vitest run` | **127 / 127**, 6 files, ~27 s |
| Dependency audit | `npm audit` (root and clarinet) | **0 vulnerabilities** |
| CI | GitHub Actions `ci.yml`, `security.yml` | Green on `main` (latest scheduled security run 2026-11-02, success) |

## 1. Maturity by test type

| Type | Status | Evidence / comment |
|---|---|---|
| Unit (off-chain) | **Strong for pure logic**: 31 test files | `agent.ts` 54, `dlmm-recenter.ts` 38, `pnl-math` 23, `metrics` 20, `flash-rebalance` 15, `lvr` 14 |
| Unit (contracts) | **Strong** | 127 tests including FINDING/FIXED adversarial pairs |
| Integration | **None** | No test wires the reads, decision, executor and journal together, even with mocked RPC |
| API / contract-interface testing against real Bitflow contracts | Partial | The receiver tests run against the mainnet Bitflow sources in `.cache/requirements`. There is no equivalent for the DLMM router |
| End-to-end | **Manual only** | Testnet rehearsals (v2 lifecycle, multisig, key rotation) and mainnet smoke tests, recorded as txids in docs. No automated E2E |
| Smart-contract fuzz / invariant | **Partial** | Seeded LCG sequences (5 seeds × 70 steps), solvency invariants only; no value-transfer invariant (missed W-01) |
| Security testing | Partial | Adversarial regressions from the October audit; CodeQL; `npm audit`. No secret scanning, no Clarity static analysis |
| Performance / load | **None** | Not very relevant at one tx per 30 min. **RPC-quota load is relevant**: a 2026-09-15 incident was caused by quota exhaustion |
| Failure and recovery testing | **None** | No test of a crash mid-recenter, a corrupt state file, RPC hang, CoinGecko outage, restart or rebuild-from-zero |
| Cross-environment | Manual | Testnet versus mainnet differences (token `impl-trait` rewrite) are untested live |
| Mutation testing | One manual mutation (v1) | None for v2 |

## 2. Untested modules on the money path

1. `src/m1/agent-cli.ts`: the main loop (914 lines). It cannot be imported in a test because `main()` runs on import (`:911`).
2. `src/m1/dlmm-recenter-exec.ts`: withdraw, chunked swaps, re-add and pending resume (≈600 lines; 1 test, of the width pin only). It has the **most incident history** in the project.
3. `src/m1/actions.ts`: the XYK transaction builder (post-conditions, min-outs).
4. `src/m1/wallet.ts`: key and seed loading.
5. `src/m1/journal.ts`: the healthcheck ping (alert path).
6. `src/m1/ai/tune.ts`: clamp and NaN behaviour.
7. Every operator CLI, including `rotate-key-cli.ts` (only the plan is tested) and the vault-v2 CLIs that will deploy mainnet contracts.

## 3. Tests that don't reflect production

- **No test runs with the production flag set.** The unit file's `--live --yes-mainnet --max-trades 60`, `DLMM_LIVE=1` and the production `DLMM_*` values are not represented, and the production `.env` is unknown.
- **Restart behaviour is untested.** The XYK trade cap and the drawdown baseline reset on restart; no test asserts persistence (DSA-07).
- **The contract fuzz model excludes donations and always unpauses right after a write-off**, without checking fairness between holders.
- **The token is tested only with the real trait on simnet.** The live testnet deploy uses a rewritten `impl-trait`, so the mainnet bytes have never run on a live network.

## 4. Flakiness

- None observed in this run.
- Historical: Vitest's default 5 s timeout made the seeded Clarinet tests flaky locally. Fixed with 60 s (`18f558f`).
- Root tests are fast and deterministic.
- One past test leaked into live state: PR #36, "isolate the publish test from the live owner-flow file". The tests still run as root in the live directory during `install.sh`, so this class of bug remains possible.

## 5. Critical user journeys without automated coverage

| Journey | Coverage |
|---|---|
| Agent cycle: read → gate → decide → broadcast → confirm → journal | Pieces only |
| DLMM recenter with a failure at each step (withdraw fails, swap times out, re-add aborts, restart mid-sequence) | **None** |
| Safety halt → no broadcast | `assessSafety` unit only; not the orchestrator honouring it |
| KILL engaged mid-cycle | None |
| Key rotation on mainnet (drain, switch, history continuity) | Testnet rehearsal only (manual) |
| Owner withdrawal → not counted as a loss | `metrics` unit tests (good) |
| v2 deploy → link → initialize on mainnet | None (that is the W-03 risk) |
| Depositor: deposit → request → claim with Deny-mode post-conditions from the site | Testnet manual |

## 6. Recommended testing strategy

| Module | Strategy | Priority |
|---|---|---|
| `agent-cli.ts` | Move `main()` behind an `if (import.meta.main)` guard; extract `step()` with injected I/O; a mocked-RPC integration test per decision branch, including safety halt → zero broadcasts | **P1** |
| `dlmm-recenter-exec.ts` | A state-machine test harness with injected `executeDescriptor`, `waitForTx` and reads. Fault injection at every step; assert the pending state and that restart resumes correctly | **P1** |
| `actions.ts` / `dlmm-write.ts` | Snapshot the built transaction (post-condition mode, caps, min-outs) per call type; assert caps exist for every asset once DSA-09 is fixed | P1 |
| State files | A corrupt or missing file per state file; assert breakers fail **closed** | P1 |
| Restart | Persist and assert the XYK count and the drawdown baseline across a simulated restart | P1 |
| Contracts | Add a value-transfer invariant ("no actor's value rises from another actor's action except fees"), donations, a W-01 regression, and an overflow test with supply ≫ assets. Add `clarinet check` in CI. Consider Rendezvous / fast-check property fuzzing | **P1** (before audit) |
| Deploy tooling | Dry-run test of `vault-v2-cli` deploy/initialize that asserts the chain-id check, the commit pin and required principals | P1 (before mainnet v2) |
| Failure / recovery | A scripted scratch-VM rebuild and restore drill (see the DR doc). An RPC-hang test confirming the cycle watchdog | P2 |
| Load | Count RPC calls per tick and alert if they approach the plan quota | P3 |
