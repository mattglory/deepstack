## Why

The health check is the only thing that pages us, and before this it only said "ok" or "fail", with no reason. Several safety events never reached it at all (assessment 2026-11, DSA-06; roadmap D1):

| Event | Before |
|---|---|
| KILL left on for days | ping **ok** every cycle |
| Drawdown halt (needs a human) | ping **ok** |
| Divergence / no price / pool paused, persisting | ping **ok** |
| XYK transaction aborted on chain, or broadcast rejected | ping **ok** (only DLMM and flash alerted) |
| `--max-trades` reached (XYK leg stops for good) | ping **ok** |
| Native STX below the fee reserve | nothing (only a refused trade) |
| Disk filling up | nothing |
| Journal write failing | `console.warn` only |

Already alerting, unchanged: failed cycles and the circuit breaker, the watchdog, a DLMM or flash failure, a failed telemetry publish, a reservation over-claim, unreadable risk state.

## Change

- **`alerts.ts` (new, pure):** each cycle collects its safety events, each with a kind, a severity and a one-line reason.
  - **fail** needs a human: the cycle's ping is `/fail`.
  - **info** is worth seeing: the ping stays ok and carries the line.
  - healthchecks.io notifies on the check changing state, not on every ping, so a persisting condition is one alert.
- **The ping carries a body:** `pingHealthcheck(status, body)` POSTs a short plain-text body. healthchecks.io shows it in the check's log and in the alert. Fail lines come first, capped at 4 kB. Without a body it is the same GET as before.
- **Nothing secret leaves:** the body is redacted twice (by the builder and again in `pingHealthcheck`). Removed are:
  - the value of every secret-named env var (keys, tokens, `HEALTHCHECK_URL`, `STACKS_API*`), including long path segments of URL-valued ones, so the healthcheck UUID alone is caught;
  - URL query strings and userinfo.

  The URL is never logged. Tested.
- **Rules:**
  - **KILL** is deliberate: info while it's on. **Fail once it has been on `KILL_ALERT_HOURS`** (default 24). Its age is the KILL file's mtime, so it survives a restart.
  - **Drawdown halt:** fail at once.
  - **Self-clearing halts** (divergence, no price, pool paused): info, then **fail once they've lasted `HALT_ALERT_CYCLES`** (default 4, i.e. 2 h). For calibration: in 1,613 cycles from 20 Oct to 24 Nov the longest such halt lasted 2 cycles, and there have been none since 28 Nov.
  - **XYK abort or rejected broadcast:** fail. A refused trade, such as a nonce gap, is info.
  - **`--max-trades`:** fail on the first cycle it blocks, then info. The trade that reaches the cap is not itself the alert.
  - **Native STX below `STX_FEE_RESERVE`:** fail. It's 297 STX today against a 50 STX reserve.
  - **Disk:** free space under the journal directory below `DISK_MIN_FREE_MB` (default 500): fail.
  - **Journal writes that failed since the last cycle:** fail. A failed write still never stops the agent.
- **Error paths:** the cycle-error, watchdog and skipped-cycle pings now say what happened, and whether the circuit breaker is active.
- **`npm run m1:alert-drill`:** sends one of each alert, labelled `DRILL (not a real event)`, as a `/fail` then an ok ping (each one a down/up notification), 30 s apart. Without `--send` it only previews. It never prints the URL, and it's safe while the agent runs, since the agent's next ping restores the real state.
- An `alerts` journal line is written whenever a cycle has events.

## Live behaviour change

Nothing the agent trades, sizes, or halts on changes. Only what the health check is told changes. The cycle's ping now carries a short text body with the cycle's safety events. It also becomes a `/fail` (an alert) in six situations that used to ping ok or nothing:
- a drawdown halt;
- a divergence, no-price or pool-paused halt lasting 4+ cycles;
- KILL on for 24 h or more;
- an XYK transaction that aborted or was rejected;
- the first cycle `--max-trades` blocks;
- native STX below the fee reserve, disk below 500 MB free, or journal lines that couldn't be written.

Today none of these is true (KILL off, 297 STX, safe=true), so the first cycle after deploy should ping ok with no body. The one to confirm: how many XYK trades have been made against `--max-trades 1000`. If the cap is already reached, the first cycle alerts once.

## Drill

The roadmap acceptance is "each alert fired once in a drill":
1. Check that the healthchecks.io check's integrations notify **both** founders.
2. On the VPS: `npm run m1:alert-drill`, to preview the 9 bodies.
3. Then `npm run m1:alert-drill -- --send`, about 9 minutes.
4. Each founder confirms 9 "down" and 9 "up" notifications, each body starting `DRILL`. Record who got what.

I checked it locally against a stand-in server: each alert is a POST to `/<uuid>/fail` with the DRILL body, then a POST to `/<uuid>` clearing it, and the URL appears nowhere in the output.

## New settings (for the env reference, #68)

These are read through `envPositive(...)`. #68's widened check catches that form, so whichever of the two merges second needs the rows:

| Variable | Default | Purpose |
|---|---|---|
| `KILL_ALERT_HOURS` | `24` | KILL older than this pings fail |
| `HALT_ALERT_CYCLES` | `4` | A self-clearing safety halt lasting this many cycles pings fail |
| `DISK_MIN_FREE_MB` | `500` | Free space under the journal directory below this pings fail |

## Tests

Typecheck clean, 566 pass / 0 fail (546 before).
- `alerts.test.ts` (11): severity and ping status, redaction (env values, URL path segments, query strings, userinfo), body order, cap and DRILL label, and each rule's thresholds. Also that the drill covers every D1 alert.
- `agent-cli.alerts.test.ts` (9), through the orchestrator harness. Each test checks both the ping status and the body:
  - a quiet cycle;
  - KILL recent vs 25 h old;
  - a halt persisting past the threshold;
  - an on-chain abort and a rejected broadcast;
  - the trade cap (ok → fail → ok);
  - low fee reserve, low disk, journal write failures.
- `agent-cli.test.ts`: the drawdown-halt test now expects `["ok", "fail"]`, the intended change.
- The harness records ping bodies, and mocks `takeJournalWriteFailures`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
