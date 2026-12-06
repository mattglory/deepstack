## Why

The dashboard's main claim is that every number can be checked, and four parts of it didn't hold (assessment 2026-11, DSA-21; roadmap D4):
- **No pilot uptime.** The uptime tile is a running figure over the last ~41 days of heartbeats, 96.7% today. Nothing on the page shows the pilot's **97.3%** from PILOT_RESULTS.md, and that figure couldn't be reproduced from the repo: `dashboard/metrics.json` only holds July data, and the live telemetry keeps only the newest 2,000 heartbeats.
- **The wallet comes from the gist.** The page took the agent's wallet, and its rotation history, from the gist's `wallet` and `walletMigrations` fields. A gist naming another wallet would point the balances, activity table and explorer link at that wallet.
- **`updated` isn't checked.** Two telemetry copies were ranked by `updated`, so a copy dated in the future would always win and read as "live".
- **No Content-Security-Policy.**

## Change

- **`dashboard/pilot-2026-09.json`.** The 1,401 in-window heartbeats, copied unchanged from the telemetry gist revision published at the close: `4ef63a0f`, 2026-09-27T21:27Z, with its sha256 in the file. It has the shape of `metrics.json` plus `pilotEndedAt`, so `METRICS_PATH=dashboard/pilot-2026-09.json npm run m2:pnl` reproduces:
  - **97.3% (1401/1440)**;
  - **4,490.13 → 3,868.67 STX**;
  - **−1.08%** vs HODL.

  PILOT_RESULTS.md's "verify this" line now points at it. The transaction columns still need `journal/*.jsonl`, which stays on the VPS.
- **A "Pilot uptime" tile from the archive.** It reads 97.3%, 1,401 of 1,440 heartbeats, 2026-08-28 → 2026-09-27, closed. The running figure is relabelled "Uptime, recent".
- **`AGENT_WALLETS` in `pnl-math.js`.** The current wallet `SP33TPST…YV4`, plus `SP23PF43…WK60` until the rotation at 2026-11-11T13:37:02Z. The page no longer reads either wallet field from the telemetry, and a future rotation updates this list in a reviewed commit. `agentWallets` is removed.
- **`pickTelemetry`.** A copy is rejected, not rendered, if:
  - its `updated` or last sample time is missing or more than 10 minutes in the future;
  - or it names a wallet that isn't one of the agent's.

  The freshest remaining copy wins, and the status line says what was ignored and why.
- **A CSP meta tag.** `default-src 'none'`; the inline script allowed by its sha256 hash; `style-src 'unsafe-inline'`, needed for the `style` attributes; `connect-src` limited to self, `api.mainnet.hiro.so` and `gist.githubusercontent.com`; `img-src 'self' data:`; `base-uri` and `form-action` set to none.

## Live behaviour change (public dashboard)

- A "Pilot uptime 97.3%" tile appears, and the existing tile is renamed "Uptime, recent".
- The wallet shown and the activity history come from the fixed list. That is the same pair the telemetry names today, so nothing visible changes.
- Telemetry with a future time or an unknown wallet is not shown, and the status line says so.
- The browser now enforces the CSP. **If you edit the page's inline script, `dashboard/page.test.js` fails and names the new hash to put in the meta tag.** I loaded the page in headless Chrome against live data: no CSP violations, all panels render, and the address link is `SP33TP…4YV4`.

No agent code changes.

## Tests

- `dashboard/pnl-math.test.js`:
  - a tampered gist: a foreign wallet, a future `updated`, a future last sample, a missing wallet and a garbage time are each rejected, and a small clock skew is allowed;
  - the fixed wallet set;
  - the archive's uptime equals PILOT_RESULTS.md (1,401 / 1,440 / 97.3%).
- `dashboard/page.test.js`, new:
  - the CSP exists and denies by default;
  - its hash matches the inline script (checked by mutating the script: the test fails and prints the new hash);
  - `connect-src` equals the hosts the page fetches;
  - no inline event-handler attributes.

Typecheck clean, `npm test` 551 pass / 0 fail.

## Not in this PR

The other DSA-21 wording items are docs cleanup (roadmap E1):
- README "Kill switch … instantly", "Failure streak stop" and "never less";
- the PILOT_RESULTS incident count (line 78 against line 162);
- FLASH_REBALANCE.md.

`pilotEndedAt` isn't written by the agent: the pilot is closed and its end is fixed in the archive.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
