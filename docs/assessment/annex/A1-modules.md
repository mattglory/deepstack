> Annex to the 2026-11-03 assessment. Working notes from a read-only discovery pass at `690c5b0`. Findings here are consolidated, verified and ranked in [../RISK-REGISTER.md](../RISK-REGISTER.md); where they differ, the register wins. Paths under `scratchpad/` are local evidence copied to `.beads/review/assessment-2026-11-03/` (git-excluded).

# DeepStack: module inventory (read-only discovery pass)

Repo: `/home/unixx/Desktop/Workspace/Matt/deepstack` at HEAD `690c5b0` (2026-11-03). About 13.3k lines of TS/JS under `src/` and `dashboard/`.
Method: I read the code directly and did not trust the doc comments. Where a comment disagrees with the code, I say so. I modified nothing, ran nothing that signs, and did not run `npm test` (the counts below come from grepping `test(`/`it(`).

Production entrypoint (`deploy/deepstack-agent.service:39`):
`node --import tsx src/m1/agent-cli.ts --live --yes-mainnet --interval 1800 --max-trades 60`, `WorkingDirectory=/opt/deepstack`, `ReadWritePaths=/opt/deepstack/journal /opt/deepstack/dashboard`.

Status labels: **LIVE** = on the production code path every cycle. **LIVE-GATED** = in the live loop but broadcasts only behind a flag. **PAPER** = runs in the live loop, computes or journals only. **DISABLED** = reachable only through a constant or flag that is currently off. **OPERATOR** = manual CLI. **RESEARCH** = analysis scripts. **LEGACY** = PoC spike, not used by m1/m2.

---

## 1. Single-cycle control flow (agent-cli.ts)

`main()` (`agent-cli.ts:637`):
1. Parse flags (`:64-77`). `live = --live && --yes-mainnet` (`:639`). `--max-trades` defaults to 1. `--tune-every` defaults to 10 cycles, which is 5 h at 1800 s.
2. `getWallet()` (`wallet.ts:77`) loads `.env` from the cwd (`wallet.ts:15`). It accepts a hex key or a 12/24-word seed and derives the address. `STACKS_NETWORK` defaults to **testnet** (`wallet.ts:35`).
3. Load the persisted DLMM counters (`:669`, `journal/dlmm-failstreak.json`) and flash counters (`:674`, `journal/flash-failstreak.json`).
4. Create the supervisor (`:886`). A thrown cycle triggers a `cycle-error` journal entry and `pingHealthcheck("fail")` (`:888-889`). Consecutive failures feed the circuit breaker (`MAX_CONSECUTIVE_FAILURES`, default 5, `:687`).
5. Loop: `runStep()`, then `sleep(interval)` (`:896-904`). There is no per-cycle overall timeout.

`step()` (`:688-880`):

| Phase | What happens | Evidence |
|---|---|---|
| **Read** | `readMarket()`. It runs these in parallel: `getPoolState` (src/pool.ts, through src/stacks.ts, **no failover/timeout**), XYK token balances, LP balance, CoinGecko mid, STX balance. Then a withdraw quote for the LP value, then `dlmmPositionValueY` (DLMM pool state, user position over many bins, DefiLlama STX price, free USDCx balance, fee calc from `journal/dlmm-deposit.json`). The DLMM read falls back to the last-known or disk-seeded value. | `:211-255`, `:168-209`, `:152-166` |
| Session baseline | `sessionStart = first portfolioY of this process` | `:700-703`, **in-memory only** |
| **AI tune** (every N cycles) | `tuneParams` calls OpenRouter. Then `applyVolBand` replaces the band with a realized-vol band from metrics history. Then `applyAllocation`. A `tune` journal entry is written. | `:704-744` |
| Circuit breaker | `circuitOk = supervisor.consecutiveFailures() < 5` | `:746-750` |
| **Safety gate** | `assessSafety`: KILL file or `KILL_SWITCH=1`, pool-status, CoinGecko divergence >500 bps, session drawdown >1500 bps (withdrawals added back), and fail-closed when there is no external price | `:755-765`, `safety.ts:82-120` |
| **Decide + execute XYK** (`act`) | Nonce safety only if `canTrade` (`:303-310`). Arb detection plus the Bybit paper hedge (`:326-349`). `recordSample` writes metrics.json (`:381-398`). Safety halt returns (`:399-402`). `tradableInventory` keeps the STX fee reserve (`:414`). **LP leg** if `TARGET_LP_FRACTION>0`: `decideLp`, then the pool-share cap, then the live checks, then `buildAdd/WithdrawLiquidity`, then confirm, then `adjustLpBasis` (`:417-464`). Experiment band (`:470-477`). **Rebalance** `decide`, `worthTrading` (min 5 STX), `decideExecTiming` deferral, live checks, then the flash route (**dead**, see section 4) or a capped direct swap via `buildSwapYForX/XForY` (`:479-583`). | `:278-583` |
| **Confirm** | `broadcastResult` then `waitForTx`: 24 polls x 5 s = 2 min through `withRpc`, **without the Hiro key header** | `:79-94`, `:263-276` |
| Trade count | `trades++` on success. **This counter is not persisted.** | `:768` |
| Flash counters | Persisted only if a flash was attempted | `:769-777` |
| **Journal** (finally) | One tick entry, then `xpool` (Bitflow ticker), `ststx` gap scan, DLMM step, `haven` | `:779-860` |
| **DLMM step** (if `DLMM_OBSERVE_PAIR`) | `dlmmLiveGate` (flag, live, circuit, safe, failStreak<limit, recenters<maxTrades), then `recenterOnce(..., dlmmLive)`. Counters are updated and saved. A `dlmm-recenter`/`dlmm-observe` journal entry is written. Errors are caught locally. | `:804-854` |
| **Publish** | `publishMetrics()` does a GitHub gist PATCH | `:867-868` |
| **Healthcheck** | `pingHealthcheck("fail")` if DLMM or flash failed this tick or publish failed, otherwise `"ok"` | `:878` |

Notes on the flow:
- A tick that executes an XYK trade can also execute a DLMM recenter in the same tick. These are sequential broadcasts. Nonce safety is re-checked inside `recenterOnce` (`dlmm-recenter-exec.ts:410`), but the safety result is the one computed at the start of the tick. A DLMM recenter can take many minutes: withdraw, up to 6 chunked swaps, then the add, each waited up to 40 x 6 s (`dlmm-recenter-exec.ts:180-199`). Market data from the start of the tick can therefore be stale by the time of the later broadcasts.
- If `readMarket` throws, `act`'s `finally` is never reached. There is then no tick journal entry, no publish, and only the supervisor's fail ping. This is by design, but it means one missing journal line per failed cycle.

---

## 2. Module inventory table

Legend for persistence: R = reads, W = writes. "metrics" is `dashboard/metrics.json` (`METRICS_PATH`). All paths are relative to the cwd (`/opt/deepstack`).

| Module (+CLI/test) | Purpose | Status | Tests | Wired in live | Persistence | External calls (timeout / failover) | Notes |
|---|---|---|---|---|---|---|---|
| `m1/agent-cli.ts` | Main loop / orchestrator | LIVE | **none** (cannot be imported: `main()` runs at import, `:911`) | is the entrypoint | via sub-modules. KILL is read through safety | Hiro `/extended/v1/tx` via withRpc, 15 s, failover, **no hiro key** (`:83-87`) | 914 lines. Holds module-level mutable state (`tickJournal`, `rebalDefer`, `lastRegime`, caches). `trades` and `sessionStart` are not persisted. Hardcoded 0.5% fee (`:577`). |
| `m1/agent.ts` (+agent.test.ts, 54 tests) | Pure decision core: `decide`, `decideLp`, `bandBpsFromVol`, `exceedsPoolShare`, `decideExecTiming`, live gates, counter state machines, `tradableInventory` | LIVE | good: gates, counters, decide/LP, fee reserve | yes | none (env reads only) | none | `defaultParams` (`:51-63`) hardcodes caps: 50 STX/swap Y, 0.0015 sBTC X, add 0.0003 sBTC. `FLASH_RECEIVER_ADDS_CAPACITY=false` const (`:342`). |
| `m1/actions.ts` | Builds, signs, and broadcasts XYK add/withdraw/swap via `xyk-core-v-1-2` | LIVE | **none directly** (quotes slippage helpers are tested in agent.test) | yes (`agent-cli:445-448,567-570`) | none | `fetchNonce` via withRpc. **`broadcastTransaction({network})` (`:117`) goes to the SDK default Hiro endpoint: no failover, no timeout, no API key.** | `PostConditionMode.Allow` + sender input caps (`:65-73`). Fee 0.05 STX hardcoded. |
| `m1/quotes.ts` | Read-only core quotes (`get-dlp/dy/dx`, get-pool, withdraw quote), slippage helpers | LIVE | indirectly (slippage helpers) | yes | none | Hiro via withRpc + hiroFetch (15 s) | |
| `m1/contracts.ts` | XYK pair registry (`PAIRS`), `PAIR` env | LIVE | none | yes | none | none | Hardcoded Bitflow deployer `SM1793…`, sBTC `SM3VDX…`, aeUSDC `SP3Y2Z…`. `stx-aeusdc` is marked deprecated/exit-only. |
| `m1/wallet.ts` | `.env` loader, key/seed resolution, balances | LIVE | **none** | yes | R `.env` (cwd) | Hiro via withRpc (mainnet) | `apiBase()` hardcodes Hiro, used only for testnet. Separate `ftBalance` duplicates `dlmm-recenter-exec.ftBalance`. Balance endpoint is called once per token (2-4 calls per tick for the same JSON). |
| `m1/rpc.ts` (+rpc.test.ts, 7) | `withRpc` failover (primary `STACKS_API` + `STACKS_API_FALLBACKS`), per-attempt timeout (`RPC_TIMEOUT_MS`, 15 s), Hiro API key header | LIVE | good: failover, sticky, hang to timeout | yes | none | n/a | `withTimeout` does not abort the underlying fetch (it leaks until settled). Only read paths use it. Broadcasts and `stacks.ts` bypass it. |
| `m1/safety.ts` (+safety-cli.ts) | CoinGecko reference mid + `assessSafety` (kill, pool paused, divergence 5%, drawdown 15%, fail-closed) | LIVE | `assessSafety` covered in agent.test.ts (`:161-197`). `getExternalMid` untested. | yes | R `KILL` (cwd) | CoinGecko `simple/price`, 10 s timeout, optional `COINGECKO_API_KEY`, **single source, no fallback**. A CoinGecko outage halts all trading (by design). | Thresholds hardcoded (`:63-65`), not env-configurable. |
| `m1/nonce-safety.ts` (+test, 5) | Mempool-aware nonce gap/pending check | LIVE | pure decision tested | yes (XYK `:306`, DLMM, flash) | none | Hiro `/nonces` via withRpc | |
| `m1/journal.ts` | Daily JSONL journal + healthchecks.io ping | LIVE | **none** | yes | W `journal/YYYY-MM-DD.jsonl` (append) | `HEALTHCHECK_URL` GET, 10 s timeout | Journal write failures only `console.warn`. Healthcheck is a no-op if unset. |
| `m1/metrics.ts` (+metrics.test.ts, 20) | Telemetry samples, baselines, LP/DLMM cost basis, capital flows, wallet migrations, drawdown | LIVE | good for basis, migration, flows | yes | R/W `dashboard/metrics.json` (**non-atomic `writeFileSync`**, `:323,353,386,410`). R/W (atomic tmp+rename) `journal/capital-flows.json`, `journal/wallet-migrations.json`. R `.deployed-commit` (falls back to `git rev-parse`) | none | **`load()` returns null on corrupt JSON (`:147-153`), and `recordSample` then starts a fresh file (`:276-286`).** A torn write therefore silently wipes history, baseline, `pilotStartedAt`, and the bases. Size limit `MAX_SAMPLES` 2000. |
| `m1/publish.ts` (+test, 5) | PATCH metrics.json (+flows/migrations) to a GitHub gist | LIVE | yes (mock fetch) | yes (`:867`) | R metrics + flows + migrations | `api.github.com/gists/{id}`, 10 s, PAT `METRICS_GIST_TOKEN` | No-op unless both gist env vars are set. The failure feeds the healthcheck. |
| `m1/supervise.ts` (+test, 10) | Keeps the loop alive, counts consecutive failures. `briefError` | LIVE | good | yes | none | none | |
| `m1/ai/tune.ts` | OpenRouter regime classification + clamped params | LIVE (if `OPENROUTER_API_KEY`) | **none** | yes (`:705`) | R `.env` (calls `loadDotenv` again) | `openrouter.ai/api/v1/chat/completions`, **no timeout** (`:63-71`), so a hung request stalls the whole cycle | Clamp does not handle NaN: `clamp(Number("abc"))` gives NaN (`:26,78-82`). In practice the band is overridden by vol (`agent-cli:604-610`) and `targetY` by allocation (see below). The **only AI value that actually survives is `slippageBps` (10-300)**, which lets the LLM raise XYK slippage up to 3%. Default model `~anthropic/claude-sonnet-latest`. |
| `m1/allocation.ts` (+test, 8) | Regime-aware targetY/targetLp (`ALLOCATION_MODE=adaptive`) | DISABLED-BY-FLAG (default `static`) | good | yes, always called (`:727`) | none (reads metrics through `currentDrawdown`) | none | When static it still **overwrites targetY to 0.5 and targetLp to `TARGET_LP_FRACTION`** (`:78-84`), discarding the AI's targetY. The name `decideAllocation` collides with `capital-allocator.ts`. |
| `m1/lvr.ts` (+test, 14) (+lvr-cli.ts) | Realized vol, LVR model | LIVE (`realizedVolDaily` sizes the XYK band and the DLMM fallback vol). CLI = RESEARCH | good | yes | CLI R metrics | CLI: Hiro quotes | |
| `m1/arb.ts` (+test, 6) | Pool-vs-CEX divergence arb detection | PAPER (journal only) | yes | yes (`:329`) | none | none | `FLASH_FEE_BPS=5` duplicated in `ststx-gap.ts:28` and `m2/flash-rebalance.ts:12`. |
| `m1/hedged-paper.ts` (+test, 4) | Route C paper P&L using Bybit funding | PAPER | pure part tested | yes (`:340`), only when arb found | none | `api.bybit.com` tickers, 8 s | |
| `m1/crosspool.ts` (+test, 7) | Bitflow ticker scan, pools with liquidity of at least $5k | PAPER | parser tested | yes (`:782`) | none | Bitflow ticker gateway (`config.bitflowTickerApi`), 10 s | Output also feeds `haven`. |
| `m1/ststx-gap.ts` (+test, 4) | stSTX stableswap round-trip quotes | PAPER | pure part tested | yes (`:790`) | none | Hiro via withRpc: about 6 read-only calls per tick | Hardcoded `SPQC38…`, `SP4SZE…`. Adds RPC load every tick against the 50/min unauthenticated Hiro quota. |
| `m1/haven.ts` (+test, 8) | Stablecoin "haven rotation" intent | PAPER / dormant (no execution path exists) | good | yes (`:859`) | none | none | Readiness uses Bitflow **ticker** liquidity, which (per its own comment) cannot see DLMM pools. Header status is dated 2026-07-22. |
| `m1/experiment.ts` (+test, 8) | Bounded tight-band experiment | DISABLED-BY-FLAG (`EXPERIMENT_BAND_MODE`) | good | yes (`:470`) | R always / W when on: `journal/experiment.json` (non-atomic) | none | |
| `m1/dlmm-read.ts` (+test, 4) (+dlmm-cli.ts) | DLMM pool state, bins, depth, prices, share floors | LIVE (if `DLMM_OBSERVE_PAIR`) | bin-key math only | yes | none | Hiro via withRpc | `DLMM_POOLS` registry. Deployer `SM1FKX…` is **duplicated in dlmm-read/position/write**. `dlmm-cli` has the only TODO in src (`:22`, "mapping TODO"). |
| `m1/dlmm-position.ts` (+test, 6) | User position read (many bins), `binRangeFromVol` | LIVE | proration/range only. I/O untested | yes (every tick when DLMM is on, even in observe) | none | Hiro via withRpc: about 2 calls per bin, heavy | Throws on an incomplete read (good). |
| `m1/dlmm-write.ts` (+test, 9) | Builds DLMM router call descriptors (add/move/withdraw/swap), input caps | LIVE-GATED | descriptors tested | yes via exec | none | none | Router `dlmm-liquidity-router-v-1-2`. Hardcoded STX wrapper. |
| `m1/dlmm-execute.ts` (+test, 5) | Signs and broadcasts DLMM descriptors behind a double opt-in, refuses without caps | LIVE-GATED | dry-run/refusal tested | yes | none | **`broadcastTransaction` default endpoint, no failover/timeout** (`:75`) | Withdraw is allowed with no caps (`allowNoInputCaps`). |
| `m1/dlmm-recenter.ts` (+test, 38) | Pure DLMM decisions: recenter trigger, min-dlp, sizing, sequencing, bin vol, re-add step planner, repr parsers | LIVE-GATED | strong | yes | none | none | |
| `m1/dlmm-recenter-exec.ts` (+dlmm-width-pin.test.ts, 1) | Shared orchestrator `recenterOnce`: open / hold / recenter (withdraw, chunked swaps, re-add), pending re-add resume | LIVE-GATED (`DLMM_LIVE=1`) | **essentially untested** (only `pinnedHalfWidth`) | yes (`agent-cli:828`) | R/W `journal/dlmm-pending-readd.json`, `journal/dlmm-deposit.json` (clear). W metrics (`setDlmmBasis`). R metrics history. R KILL | Hiro via withRpc. **DefiLlama `coins.llama.fi` for STX/BTC USD, 10 s, single source** (`:138-150`), a different oracle from safety.ts (CoinGecko). Broadcast via dlmm-execute. | 602 lines, the riskiest untested code. Withdraw min-out = 1 (nominal, `:470`, accepted risk). Gas reserve 100 STX, fee 0.3 STX, deadline 600 s hardcoded (`:102-108`). `DLMM_MAX_TARGET_USD` default **250** also caps the *re-add* (`:257`, `capToTarget`), so a larger position shrinks unless the env var is set. Duplicates `waitForTx`/`ftBalance`. |
| `m1/dlmm-pending-state.ts` (+test, 2) | Persist the pending re-add | LIVE-GATED | round-trip | yes | R/W/rm `journal/dlmm-pending-readd.json` (atomic) | none | **Critical DR file**: it is the only record of withdrawn-but-not-re-added capital intent. |
| `m1/dlmm-fees.ts` (+test, 4), `dlmm-fees-record.ts`, `dlmm-fees-cli.ts` | Per-bin deposit record, fees earned | LIVE (fees shown in metrics). CLI OPERATOR | pure parts tested. record untested | yes | R/W `journal/dlmm-deposit.json` (atomic) | Hiro tx read via withRpc | |
| `m1/dlmm-failstreak-state.ts` (+test, 5) | Persist DLMM failStreak/recenters | LIVE | yes | yes | R/W `journal/dlmm-failstreak.json` (non-atomic, best-effort) | none | Losing the file re-arms DLMM after a stop. |
| `m1/flash-failstreak-state.ts` (+test, 5) | Same, for flash | LIVE (loaded) but flash is dead | yes | loaded `:674` | R/W `journal/flash-failstreak.json` | none | Copy-paste of the DLMM module. |
| `m1/dlmm-width.ts` (+test, 4) (+dlmm-width-cli.ts) | Width-decision model from telemetry | RESEARCH / OPERATOR | yes | no | CLI R metrics or a URL | optional gist URL fetch (no timeout) | |
| `m1/dlmm-recenter-cli.ts` | Manual DLMM status/open/recenter/withdraw/force-recenter/swap/reset-basis | OPERATOR (broadcasts with `--yes-mainnet`) | none | no (shares `recenterOnce`) | W pending/deposit/metrics. Publishes gist | Hiro, gist | Shares the wallet nonce with the agent. It says to pause the agent first but **does not enforce KILL** (unlike owner-withdraw/rotate-key). |
| `m1/dlmm-smoke-cli.ts` | First DLMM write verification (single-sided STX) | OPERATOR (historical) | none | no | none | Hiro, broadcast | |
| `m1/capital-allocator.ts` (+test, 12) + `allocator-cli.ts` | Venue allocation recommendation (reserve floor, caps, organic APR) | RESEARCH / OPERATOR, recommend-only | yes | no | R metrics | none | Imports `dashboard/pnl-math.js`. |
| `m1/key-rotation.ts` (+test, 6) + `rotate-key-cli.ts` | Key rotation plan/drain + CLI | OPERATOR (broadcasts, requires KILL) | plan tested. CLI untested | no | R/W `.env`, `.env.rotation`, `.env.pre-rotation`, `journal/key-rotation-progress.json`. R pending-state. W migrations | Hiro, gist | Hardcoded asset list, including a testnet vault token `ST2ZBF…`. |
| `m1/narrow-key-cli.ts` | Replace seed with single account key in `.env` | OPERATOR | none | no | R/W `.env`, `.env.phrase-backup` | none | |
| `m1/owner-withdraw-cli.ts` | Owner STX withdrawal with allowlist | OPERATOR (requires KILL, `:47`) | none | no | W capital-flows. Publish | Hiro, gist | |
| `m1/capital-flow-cli.ts` | Record deposit/withdraw tx | OPERATOR | none | no | W `journal/capital-flows.json` | Hiro, gist | |
| `m1/vault-cli.ts` | Vault v1 deploy/ops | OPERATOR, effectively LEGACY (superseded by v2 per memory/audit) | none | no | R clarity files | Hiro, broadcast | 350 lines, 9 broadcast sites. |
| `m1/vault-v2-cli.ts`, `vault-v2-multisig-cli.ts` | Vault v2 + 2-of-3 multisig ops (testnet rehearsals) | OPERATOR | none | no | R `.env.testnet*`. Multisig W `ms-*.hex`, sig json, appends `.env.testnet` | Hiro, broadcast | |
| `m1/smoke-cli.ts`, `verify-write-cli.ts`, `testnet-ping-cli.ts`, `wallet-cli.ts`, `cli.ts` | Smoke tests / preflight / dry-run demo | OPERATOR (historical) | none | no | R `.env` | Hiro | `smoke-cli.ts:8,124` claims **Deny mode**, but it uses `actions.ts`, which is **Allow** (`actions.ts:73`). The comment is stale and the printed message is misleading. |
| `m1/safety-cli.ts` | Print the safety assessment | OPERATOR | none | no | R KILL | CoinGecko, Hiro (via stacks.ts) | |
| `m2/flash-rebalance.ts` (+test, 15) | Flash sizing/sequencing (pure) | DISABLED (const) | good | imported indirectly | none | none | |
| `m2/flash-rebalance-exec.ts` | Arm + flash-loan rebalance executor | DISABLED: unreachable because `useFlashRoute` requires `FLASH_RECEIVER_ADDS_CAPACITY` (const `false`), whatever `FLASH_LIVE` says | **none** | imported, never runs | R KILL | Hiro via withRpc. `broadcastTransaction` default endpoint (`:107,136`) | Hardcoded FlashStack core `SP20XD…`, receiver name. `.env.example` advertises `FLASH_LIVE=0` as if it were the switch, but it is not sufficient. |
| `m2/receiver-cli.ts` | Deploy/arm/flash the receiver contract | OPERATOR | none | no | R contract file | Hiro, broadcast | |
| `m2/presplit-cli.ts` | Chunked swaps to bring inventory to 50/50 | OPERATOR (broadcasts. Says to use KILL but does not check it) | none | no | none | Hiro. Own `waitForTx` without hiro key | Imports `../../src/pool` (odd path). |
| `m2/pnl.ts` (+test, 7) + `pnl-cli.ts` | P&L report from journal + metrics | RESEARCH / OPERATOR | report tested | no | R `journal/*.jsonl`, metrics | none | |
| `m2/pilot-start-cli.ts` | Anchor the pilot window (irreversible) | OPERATOR | `markPilotStart` tested in metrics.test | no | W metrics | none | |
| `src/pool.ts` (+pool.test.ts, 3) | XYK reserves to mid (`getPoolState`) | **LIVE.** The header calls it "PoC-spike code, superseded", but `agent-cli.ts:14,213` calls `getPoolState` every tick | `midFromReserves` only | **yes** | none | via stacks.ts | Mislabelled legacy that sits on the hot path. `get-decimals` is re-read for both tokens every tick. |
| `src/stacks.ts` | No-arg read-only calls, ABI introspection | **LIVE** (through pool.ts) | none | **yes** | none | `fetchCallReadOnlyFunction` with `network:"mainnet"` and **no `client`**: hardcoded Hiro default, **no failover, no timeout, no API key** (`:61-68`). `getReadOnlyFunctions` uses raw fetch on `config.stacksApi` | **The most important gap in rpc.ts coverage**: each tick's first and most critical read bypasses failover. |
| `src/config.ts` | Env defaults (Hiro, Bitflow ticker, sender) | LIVE (used by rpc/quotes/crosspool) | none | yes | none | none | Also holds spike-only `targetSpreadBps`/`lpRangeBps`. |
| `src/index.ts`, `src/mm.ts`, `src/bitflow.ts`, `src/feeYield.ts` | PoC spike: ticker, quote, LP range, fee yield | LEGACY-ABANDONED (only `npm run spike`) | none | no (no m1/m2 import) | none | Bitflow ticker, Hiro (no timeouts) | Safe to archive. |
| `src/yield/*` (cli, defillama, stacksLending, types) | Read-only lending-yield scan | RESEARCH | none | no | none | DefiLlama yields API, no timeout | |
| `dashboard/pnl-math.js` (+test, 23, +`.d.ts`) | Browser/Node P&L math: HODL, IL-adjusted return, organic APR, capital-flow adjustments | Dashboard (`index.html`) + allocator-cli. Not on the agent path | good | no | none | none | `.d.ts` is kept in sync by hand (`pnl-math.d.ts:5`). |

---

## 3. Mermaid dependency graph (main modules)

```mermaid
graph LR
  subgraph LIVE["Live agent path"]
    AC[m1/agent-cli.ts]
    AG[m1/agent.ts]
    ACT[m1/actions.ts]
    Q[m1/quotes.ts]
    CT[m1/contracts.ts]
    W[m1/wallet.ts]
    RPC[m1/rpc.ts]
    CFG[config.ts]
    POOL[pool.ts]
    STK[stacks.ts]
    SAF[m1/safety.ts]
    NON[m1/nonce-safety.ts]
    MET[m1/metrics.ts]
    PUB[m1/publish.ts]
    JRN[m1/journal.ts]
    SUP[m1/supervise.ts]
    TUNE[m1/ai/tune.ts]
    ALLOC[m1/allocation.ts]
    LVR[m1/lvr.ts]
    EXP[m1/experiment.ts]
  end
  subgraph PAPER["Paper / observe-only in loop"]
    ARB[m1/arb.ts]
    HP[m1/hedged-paper.ts]
    XP[m1/crosspool.ts]
    SG[m1/ststx-gap.ts]
    HAV[m1/haven.ts]
  end
  subgraph DLMM["DLMM (gated by DLMM_OBSERVE_PAIR / DLMM_LIVE)"]
    DRE[m1/dlmm-recenter-exec.ts]
    DR[m1/dlmm-recenter.ts]
    DRD[m1/dlmm-read.ts]
    DPOS[m1/dlmm-position.ts]
    DW[m1/dlmm-write.ts]
    DX[m1/dlmm-execute.ts]
    DPS[m1/dlmm-pending-state.ts]
    DF[m1/dlmm-fees.ts]
    DFR[m1/dlmm-fees-record.ts]
    DFS[m1/dlmm-failstreak-state.ts]
  end
  subgraph FLASH["Flash (dead: const false)"]
    FRE[m2/flash-rebalance-exec.ts]
    FR[m2/flash-rebalance.ts]
    FFS[m1/flash-failstreak-state.ts]
  end

  AC --> W & POOL & Q & CT & ACT & AG & SAF & NON & MET & PUB & JRN & SUP & TUNE & ALLOC & LVR & EXP & RPC
  AC --> ARB & HP & XP & SG & HAV
  AC --> DRE & DPOS & DF & DRD & DFS
  AC --> FRE & FFS
  ACT --> CT & RPC & Q
  Q --> CFG & CT & RPC
  W --> CT & RPC
  RPC --> CFG
  POOL --> STK --> CFG
  SAF --> CT
  NON --> RPC
  PUB --> MET
  TUNE --> W & AG
  HAV --> ALLOC
  XP --> CFG
  SG --> RPC
  DRE --> RPC & W & DRD & AG & MET & DPOS & DW & DR & DX & NON & SUP & DPS & DF & DFR & LVR
  DPOS --> RPC & DRD
  DRD --> RPC
  DX --> DW
  DFR --> RPC & DRD & DF
  DFS --> AG
  FFS --> AG
  FRE --> RPC & W & Q & NON & FR

  classDef bypass fill:#fdd,stroke:#c00;
  class STK,ACT,DX,FRE,TUNE bypass;
```

Red nodes contain network calls that bypass `withRpc` failover or lack a timeout: `stacks.ts` (reads), `actions.ts`/`dlmm-execute.ts`/`flash-rebalance-exec.ts` (broadcast), `ai/tune.ts` (OpenRouter, no timeout).

Operator CLIs, which are leaves outside the live graph: `dlmm-recenter-cli → dlmm-recenter-exec, dlmm-*, metrics, publish`. `rotate-key-cli → key-rotation, dlmm-pending-state, metrics, publish, wallet, rpc`. `owner-withdraw-cli / capital-flow-cli → wallet, metrics, publish`. `allocator-cli → capital-allocator, metrics, dashboard/pnl-math.js`. `presplit-cli → pool, actions, contracts, wallet, rpc`. `receiver-cli → flash-rebalance-exec`. `pnl-cli → m2/pnl, metrics`. `vault*-cli → wallet, rpc`. Legacy: `index.ts → bitflow, stacks, pool, feeYield, mm, config`. `yield/cli → stacksLending → defillama`.

---

## 4. Feature flags / env switches (code defaults)

| Variable | Default | Effect | Evidence |
|---|---|---|---|
| `--live` + `--yes-mainnet` | off | both are required for any broadcast | `agent-cli.ts:639` |
| `STACKS_NETWORK` | **testnet** | XYK broadcast refuses if not mainnet | `wallet.ts:35`, `agent-cli.ts:441,513` |
| `--max-trades` | 1 (prod 60) | lifetime per **process** for XYK (resets on restart). DLMM recenters and flash attempts are persisted | `agent-cli.ts:74,768,824` |
| `TARGET_LP_FRACTION` | 0 | XYK LP leg off when 0 | `agent.ts:58` |
| `ALLOCATION_MODE` | static | adaptive regime allocation | `allocation.ts:54` |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | unset / `~anthropic/claude-sonnet-latest` | AI tuning on/off | `ai/tune.ts:43-47` |
| `DLMM_OBSERVE_PAIR` | unset | enables the whole DLMM step + DLMM valuation | `agent-cli.ts:169,804` |
| `DLMM_LIVE` | unset | DLMM broadcasts (plus the gate conditions) | `agent-cli.ts:817` |
| `DLMM_HALF_WIDTH` / `DLMM_PIN_HALF_WIDTH` | 3 (clamped 1-50) / unset | fallback width / pin | `agent-cli.ts:808`, `dlmm-recenter-exec.ts:84` |
| `DLMM_TARGET_USD` / `DLMM_MAX_TARGET_USD` | 40 / 250 | open size / hard cap (also on re-add) | `agent-cli.ts:809`, `dlmm-recenter-exec.ts:257` |
| `DLMM_FAIL_STREAK_LIMIT` | 2 | DLMM stop after N failed attempts | `agent-cli.ts:670` |
| `DLMM_MAX_POOL_SHARE_BPS` | 1000 | local-depth cap | `dlmm-recenter-exec.ts:433` |
| `DLMM_REBALANCE_SLIPPAGE_BPS` / `_MAX_DIVERGENCE_BPS` / `_CHUNK_VALUE_Y` | 100 / 300 / 600 | re-add swap guards | `dlmm-recenter-exec.ts:316-320` |
| `FLASH_LIVE` | 0 | **not sufficient**: also needs the code constant `FLASH_RECEIVER_ADDS_CAPACITY=true` | `agent.ts:342-346`, `agent-cli.ts:524-529` |
| `FLASH_MAX_SWAP_Y_BASE` / `FLASH_FAIL_STREAK_LIMIT` | 150 STX / 2 | | `flash-rebalance-exec.ts:196`, `agent-cli.ts:675` |
| `EXPERIMENT_BAND_MODE` | off | tight-band experiment | `experiment.ts:34` |
| `KILL_SWITCH=1` or file `KILL` | off | halts XYK (through safety), DLMM, and flash | `safety.ts:85`, `dlmm-recenter-exec.ts:376,402`, `flash-rebalance-exec.ts:183` |
| `MAX_CONSECUTIVE_FAILURES` | 5 | circuit breaker | `agent-cli.ts:687` |
| `STX_FEE_RESERVE` / `MIN_TRADE_VALUE_Y` | 50 STX / 5 | XYK fee reserve / min trade | `agent-cli.ts:58,60` |
| `MAX_POOL_SHARE_BPS` | 200 | XYK LP share cap | `agent.ts:114` |
| `EXEC_MIN_EDGE_BPS` / `EXEC_MAX_DEFER` | 0 / 6 | execution-timing deferral | `agent.ts:142-143` |
| `STACKS_API` / `STACKS_API_FALLBACKS` / `HIRO_API_KEY` / `RPC_TIMEOUT_MS` | Hiro mainnet / none / none / 15000 | read failover | `config.ts:5`, `rpc.ts` |
| `COINGECKO_API_KEY` | none | reference price quota | `safety.ts:34` |
| `HEALTHCHECK_URL`, `METRICS_GIST_ID`+`METRICS_GIST_TOKEN` | none | alerting / publish | `journal.ts:38`, `publish.ts:26` |
| `PAIR` | sbtc-stx | XYK pair | `contracts.ts:62` |
| `*_PATH`, `JOURNAL_DIR`, `MAX_SAMPLES` | see persistence | | |

`.env.example` documents none of the DLMM_*, HIRO_API_KEY, STX_FEE_RESERVE, MIN_TRADE_VALUE_Y, ALLOCATION_MODE, or *_PATH variables. Production DLMM settings cannot be inferred from the repo. I did not read the VPS `.env`.

---

## 5. On-disk state (backup / DR view)

All paths are relative to `/opt/deepstack`. `deploy/install.sh:29-31` rsyncs with `--delete` but excludes `.env*`, `journal`, `dashboard/metrics.json`, and `KILL`.

| File | Writer(s) | Reader(s) | Atomic? | Loss impact |
|---|---|---|---|---|
| `.env` | narrow-key-cli, rotate-key-cli (operator) | wallet.ts (every start), tune.ts | yes (tmp+rename) in CLIs | **Hot key + all config.** Loss means no agent. Must be backed up securely (it is a secret). |
| `.env.rotation`, `.env.pre-rotation`, `.env.phrase-backup` | rotate/narrow CLIs | same | yes | secrets, transient |
| `journal/YYYY-MM-DD.jsonl` | journal.ts (append, every tick) | pnl-cli | append | audit trail / evidence |
| `dashboard/metrics.json` | metrics.ts recordSample (every tick), adjustLpBasis, setDlmmBasis, markPilotStart | agent (vol bands, drawdown, DLMM cache seed, DLMM vol), publish, CLIs | **NO** (`writeFileSync`) | Pilot baseline, `pilotStartedAt`, LP/DLMM cost basis, vol history. **A corrupt file is silently replaced with a fresh one** (`metrics.ts:147-153,276-286`). The gist mirror is the only off-box copy. The git-tracked `dashboard/metrics.json` is a stale July snapshot (37 samples, 2026-07-21). |
| `journal/capital-flows.json`, `journal/wallet-migrations.json` | capital-flow/owner-withdraw/rotate CLIs | metrics, publish, safety drawdown add-back | yes | Without it, withdrawals look like drawdown and can trip the safety halt or the defensive regime. Migrations keep history across key rotation. |
| `journal/dlmm-pending-readd.json` | dlmm-recenter-exec | dlmm-recenter-exec | yes | **Withdrawn capital awaiting re-add.** If lost, tokens sit loose in the wallet and the agent would later "open" from balances instead. |
| `journal/dlmm-deposit.json` | dlmm-fees-record | dlmm-fees, agent valuation | yes | fee figure only (can be re-seeded by `m1:dlmm-fees seed`) |
| `journal/dlmm-failstreak.json`, `journal/flash-failstreak.json` | agent | agent | **no** | Loss silently **re-arms** a DLMM stop and resets lifetime recenters. |
| `journal/experiment.json` | agent (only if mode on) | agent | no | experiment budget |
| `journal/key-rotation-progress.json` | rotate-key-cli | rotate-key-cli | yes | mid-rotation resume |
| `KILL` | operator (`deploy/watch.sh kill`) | safety, dlmm exec, flash exec, owner-withdraw, rotate-key | n/a | control file |
| `.deployed-commit` | deploy/install.sh | metrics.ts | n/a | provenance only |

In-memory only (lost on every restart; `Restart=always`): `sessionStart` (the **drawdown baseline**, `agent-cli.ts:700-703`), XYK `trades`, `rebalDefer`, `lastRegime`, the RPC preferred index, and the publish failStreak. A restart therefore resets the 15% session-drawdown halt to the current portfolio value.

---

## 6. External dependencies summary

| Service | Callers | Timeout | Failover |
|---|---|---|---|
| Hiro Stacks API (reads) | wallet, quotes, nonce-safety, dlmm-*, ststx-gap, flash-exec, agent waitForTx | 15 s per endpoint (withRpc) | yes, if `STACKS_API_FALLBACKS` is set. API key only through `hiroHeaders`/`hiroFetch` (agent-cli `waitForTx` and presplit omit it) |
| Hiro read-only via **stacks.ts** (`getPoolState`, every tick) | pool.ts | **none** | **none** (SDK default URL, ignores `STACKS_API`) |
| Hiro broadcast | actions.ts, dlmm-execute.ts, flash-rebalance-exec.ts, CLIs | **none** | **none** (SDK default) |
| CoinGecko | safety.ts | 10 s | none (fail-closed halt) |
| DefiLlama coins | dlmm-recenter-exec (STX/BTC USD) | 10 s | none |
| DefiLlama yields | yield/* (research) | none | none |
| Bitflow ticker gateway | crosspool.ts (live paper), bitflow.ts (legacy) | 10 s / none | none |
| Bybit public | hedged-paper.ts | 8 s | none |
| OpenRouter | ai/tune.ts | **none** | none (falls back to defaults on error, but not on a hang) |
| GitHub gist | publish.ts | 10 s | none |
| healthchecks.io | journal.ts | 10 s | none |

---

## 7. Top technical-debt items (ranked by operational risk)

1. **The hot-path pool read bypasses RPC failover and timeouts.** `agent-cli.ts:14,213` calls `pool.ts:getPoolState`, which calls `stacks.ts:callNoArgReadOnly` (`stacks.ts:61-68`) without a `client`. That means a hardcoded Hiro URL, no `STACKS_API_FALLBACKS`, no `HIRO_API_KEY`, no timeout, and 3 calls per tick including decimals. The file headers call pool.ts "PoC-spike, superseded" and say the live agent "never hits this path" (`pool.ts:7-13`). That is true of the pool *selection* logic, but `getPoolState` itself is live. A Hiro hang here stalls the whole cycle indefinitely, because no cycle-level watchdog exists.
2. **Broadcasts have no failover or timeout.** `actions.ts:117`, `dlmm-execute.ts:75`, and `flash-rebalance-exec.ts:107,136` call `broadcastTransaction({network})` against the SDK default endpoint. The "no single point of failure" claim in `rpc.ts:1-7` covers reads only.
3. **OpenRouter fetch has no timeout** (`ai/tune.ts:63-71`), and the clamp passes NaN through (`:26`). Because the vol band and static allocation overwrite band and targetY, the AI's only surviving effect is `slippageBps` up to 300 bps. The "AI tuning" story is therefore mostly cosmetic, apart from letting the model widen slippage.
4. **metrics.json is not crash-safe.** Its writes are non-atomic (`metrics.ts:323,353,386,410`), and a corrupt file is treated as "start fresh" (`:147-153`, `:276-286`). That silently discards the baseline, `pilotStartedAt`, and the cost bases. Every other journal state file uses tmp+rename. This file is also R/W'd by operator CLIs while the agent runs, so lost-update races are possible.
5. **Restart resets risk state.** `sessionStart` (the drawdown baseline) and XYK `trades` are in-memory (`agent-cli.ts:652,677,700`). With `Restart=always`, a crash loop re-baselines the 15% drawdown halt each time and resets the lifetime `--max-trades` for XYK. The DLMM and flash counters were already fixed for exactly this class of bug (`agent-cli.ts:661-668`), but XYK was not.
6. **dlmm-recenter-exec.ts (602 lines) has essentially no tests.** Only `pinnedHalfWidth` is tested (`dlmm-width-pin.test.ts`). The withdraw, chunked swap, re-add, pending-resume orchestration is the most complex broadcast path and has the most incident history. The same is true of `agent-cli.ts` (914 lines, not importable because `main()` runs at import, `:911`), `actions.ts`, and `flash-rebalance-exec.ts`. The pure helpers are well tested; the I/O and orchestration are not.
7. **The flash route is dead code in production.** `useFlashRoute` requires `FLASH_RECEIVER_ADDS_CAPACITY`, a compile-time `false` (`agent.ts:342-346`). `FLASH_LIVE` in `.env.example` implies a runtime switch that does nothing on its own. The m2 flash executor, the flash counters, and their state file are carried but unreachable.
8. **Stale safety-state snapshot for long DLMM sequences.** `safety` is computed once per tick (`agent-cli.ts:755`) and reused across an XYK broadcast plus a multi-minute DLMM withdraw, swap, and re-add (up to roughly 4 min per tx wait, `dlmm-recenter-exec.ts:180-199`). Nonce safety and KILL are rechecked, but divergence is checked only against DefiLlama inside the re-add (300 bps), not against the CoinGecko gate.
9. **Two different price oracles.** The safety gate uses CoinGecko (`safety.ts:35`). DLMM valuation and sizing use DefiLlama (`dlmm-recenter-exec.ts:138-150`). Neither has a fallback. Disagreement between them is not monitored.
10. **Duplication.**
    - `waitForTx` is implemented 4 times: `agent-cli.ts:79`, `dlmm-recenter-exec.ts:160/180`, `flash-rebalance-exec.ts:42`, and `presplit-cli.ts:35`, with different poll counts and intervals, and two of them omit the Hiro key.
    - `ftBalance` is implemented twice (`wallet.ts:108`, `dlmm-recenter-exec.ts:127`).
    - The DLMM `DEPLOYER` constant appears 3 times (dlmm-read/position/write).
    - `FLASH_FEE_BPS` appears 3 times.
    - The failstreak-state modules are copy-paste of each other.
    - Two exported `decideAllocation` functions with different semantics (`allocation.ts:73` vs `capital-allocator.ts:93`).
    - The kill-switch check expression is repeated in 4 places.
11. **Hardcoded magic numbers that matter for money.**
    - Agent caps in `defaultParams` (`agent.ts:51-63`).
    - Safety thresholds of 500/1500 bps, not configurable (`safety.ts:63-65`).
    - Fees: XYK 0.05 STX (`agent-cli.ts:55`) and DLMM 0.3 STX (`dlmm-recenter-exec.ts:106`).
    - Gas reserve of 100 STX (`dlmm-recenter-exec.ts:100`).
    - Experiment fee attribution hardcoded at 0.5% instead of `poolFeeBps` (`agent-cli.ts:577`).
    - `DLMM_MAX_TARGET_USD=250` default silently caps the *re-add* of a larger position unless the env var is set (`dlmm-recenter-exec.ts:257`).
12. **Operator CLIs that broadcast from the same wallet do not all enforce KILL.** owner-withdraw (`:47`) and rotate-key (`:96`) enforce it. `dlmm-recenter-cli` and `presplit-cli` only *document* it, so nonce races with the live agent are possible.
13. **Stale or misleading comments.** `smoke-cli.ts:8,124` says Deny mode, but the code is Allow (`actions.ts:73`). `pool.ts`/`index.ts` headers understate pool.ts's live role. `haven.ts:9-15` status is dated 2026-07-22, and its readiness input (the Bitflow ticker) cannot see DLMM pools.
14. **RPC load.** The per-tick reads are many: a DLMM position read of about 2 calls per bin, stSTX gap at about 6 calls, repeated `/balances` per token, plus `get-decimals` per tick. These run against Hiro's 50/min unauthenticated limit. `agent-cli.ts:137-144` documents a real incident from quota exhaustion. `withRpc`'s timeout also does not abort the fetch (`rpc.ts:57-71`).
15. **Legacy code still in `src/`.** `index.ts`, `mm.ts`, `bitflow.ts`, `feeYield.ts` and `config.ts`'s spread/range fields are spike-only. `vault-cli.ts` (v1) is superseded by v2. `yield/*` is research. `.env.example` still leads with spike variables (`TARGET_SPREAD_BPS`, `LP_RANGE_BPS`) and omits most live DLMM and risk variables.

### Test coverage at a glance
31 test files and about 330 test cases (grep count). Strong coverage: agent.ts (54), dlmm-recenter.ts (38), dashboard pnl-math (23), metrics (20), flash-rebalance (15), lvr (14). **No tests**: agent-cli, actions, wallet, safety `getExternalMid`, ai/tune, journal, stacks, quotes I/O, dlmm-recenter-exec (apart from the pin), dlmm-fees-record, flash-rebalance-exec, and every CLI. The tests are offline and pure by construction, so no broadcast, confirmation, or orchestration path is exercised.
