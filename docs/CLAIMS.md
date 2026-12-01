# Public claims and what backs them

Each claim the README or the dashboard makes, and where to check it. A claim without a
check here should not be made. Re-check this list whenever the README, the dashboard or the
running configuration changes. Last checked: 2026-12-01.

Status: **holds**, **partial** (true with a stated limit), or **not current** (true before,
not today).

## Identity and operation

| Claim | Where it is made | Check | Status |
|---|---|---|---|
| The agent wallet is `SP33TPST13VDWXV25YS08PDYJ383597BJJYHP4YV4`; the previous one, `SP23PF43T06AH0BA2XD7XYKH16GECH242S238WK60`, was used until the key rotation on 11 Nov 2026 | README; dashboard (fixed wallet set) | Explorer: both addresses; the rotation transfers on 11 Nov 2026 from the old address to the new one | holds |
| Live on mainnet since July 2026 | README | Explorer: the previous wallet's July 2026 transactions, e.g. the flash-rebalance `1f826abe…b097` on 2026-07-18 | holds |
| A cycle every 30 minutes | README | `deploy/deepstack-agent.service` (`--interval 1800`); heartbeat spacing in the published telemetry | holds |
| Full-range position on Bitflow sBTC/STX (XYK) | README | LP token balance of the agent wallet on chain; `lpValueY` in the telemetry | holds |
| Concentrated position on Bitflow HODLMM sBTC/USDCx, ~70 bins | README | The position on chain, or `npm run m1:dlmm-recenter -- status`; width from `DLMM_PIN_HALF_WIDTH` on the server | **not current**: the position was withdrawn on 24 Nov 2026 and none is open (telemetry `dlmmValueY` = 0 since then) |

## Behaviour

| Claim | Where it is made | Check | Status |
|---|---|---|---|
| A recenter keeps the position whole (withdraw, swap the imbalance inside the same pool with a minimum output, re-add) | README | `src/m1/dlmm-recenter-exec.ts`; recenter transactions on chain | holds |
| Range width from measured volatility, can be pinned by the operator | README | `dlmmVol` and `pinnedHalfWidth` in `src/m1/dlmm-recenter-exec.ts` | holds |
| Performance shown as fees net of impermanent loss against holding; owner deposits and withdrawals added back | README; dashboard | `dashboard/pnl-math.js`; `withdrawnStx` / `withdrawnUsd` in `src/m1/metrics.ts`; `src/m1/capital-flow-cli.ts` records a flow only from a confirmed transaction read from the chain | holds |
| The AI layer can make the agent more cautious, never less | README | `src/m1/ai/tune.ts` (slippage `min(base, ai)`, band `max(base, ai)`, non-finite output ignored; hard caps never from the model); tests in `src/m1/ai/tune.test.ts` | holds |
| Nothing is broadcast without `--live --yes-mainnet`, mainnet only | README | `src/m1/agent-cli.ts` (argument checks at start-up) | holds |

## Safety controls (README table; details in [SAFETY_CONTROLS.md](SAFETY_CONTROLS.md))

| Control | Check | Status |
|---|---|---|
| Oracle sanity check | `assessSafety` in `src/m1/safety.ts`; applies to the XYK and DLMM paths | holds |
| Input-cap post-conditions | Deny-mode post-conditions in `src/m1/actions.ts` (XYK) and `src/m1/dlmm-execute.ts` (DLMM); visible on every transaction on chain | holds |
| Fresh minimum-output guards | Per-bin withdraw minimums and swap min-outs in `src/m1/dlmm-recenter-exec.ts` | holds |
| Size and pool-share caps | `maxSwap*` in `src/m1/agent.ts`; `MAX_POOL_SHARE_BPS` | holds |
| Drawdown halt, owner flows excluded | `src/m1/safety.ts`; `drawdownInputs` in `src/m1/risk-state.ts` | holds |
| Kill switch | `src/m1/kill.ts`; checked at the start of each cycle and again before every broadcast (`src/m1/agent-cli.ts`, `src/m1/dlmm-recenter-exec.ts`) | holds; stops the next transaction, not one already sent |
| Failure streak stop | DLMM and flash: fail-streak gates in `src/m1/agent.ts` (manual reset); whole agent: circuit breaker after `MAX_CONSECUTIVE_FAILURES` failed cycles (resets on success); tests in `src/m1/agent.test.ts` | holds, as worded in the README |

## Results

| Claim | Where it is made | Check | Status |
|---|---|---|---|
| Pilot uptime 97.3%, return vs holding −1.08% | README; PILOT_RESULTS.md | `npm run m2:pnl` on the pilot window's published telemetry (see PILOT_RESULTS.md) | holds |
| Pilot transactions: 60 (44 succeeded, 16 aborted) | README; PILOT_RESULTS.md | Explorer: transactions sent by the previous wallet between 2026-08-28 20:59Z and 2026-09-27 20:59Z (re-counted 2026-12-01: 60, of which 44 success and 16 aborted) | holds; the per-type breakdown also needs the agent's journal |
| Every number can be checked on chain | README | This file: every row above names its check | partial: the journal behind the per-type transaction breakdown stays on the agent's host |

## Vaults

| Claim | Where it is made | Check | Status |
|---|---|---|---|
| v1 retired, paused and wound down in October 2026 | README | [VAULT_MAINNET_DEPLOY.md](VAULT_MAINNET_DEPLOY.md#record-what-ran-on-mainnet) (every transaction); `get-deposits-paused` = true; vault STX balance 0 | holds |
| v2 exercised on testnet, not open to outside deposits | README | [VAULT_V2_TESTNET.md](VAULT_V2_TESTNET.md) (testnet txids); no v2 contract on mainnet | holds |
| v3 is a design | README | [VAULT_V3_DESIGN_NOTE.md](VAULT_V3_DESIGN_NOTE.md); no v3 contract deployed | holds |
| FlashStack: one live flash-rebalance (2026-07-18); the autonomous route is paused | FLASH_REBALANCE.md | Txid `1f826abe…b097` on chain; `FLASH_RECEIVER_ADDS_CAPACITY = false` in `src/m1/agent.ts` | holds; an integration proof, not evidence of customer demand |
