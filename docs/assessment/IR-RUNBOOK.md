# Incident response runbook (private)

**Status:** draft 2026-12-02 (B7, DSA-32), for approval by both founders. Stays in docs/assessment and is never pushed: it names commands, roles and weak points. Public companions on branch `sec/b7-governance`: KEY_MANAGEMENT.md, VENDORS.md, CONTINUITY.md. Holders by name: ACCESS-REGISTER.md.

Roles:
- **OPS** = Matt: operator, server root, repo admin.
- **SEC** = Hillary: security lead, halt key once #50 is installed, custodian 2.
- **OWNER** = the capital owner, holder of the cold addresses (Matt).

## 0. Rules for every incident

1. **Halt first, investigate second.** Halting is always allowed, by either founder, without approval (change policy §4). Resuming needs both.
   - OPS, from a laptop: `bash deploy/watch.sh kill` (needs `PILOT_HOST` in `.env`). Check with `bash deploy/watch.sh status`, which shows `kill : ⛔ ENGAGED`.
   - SEC, once #50 is installed: `ssh deepstack-halt@<vps> halt`, then `ssh deepstack-halt@<vps> status`.
   - On the server: `touch /opt/deepstack/KILL`.
   - KILL is checked at the start of each cycle and before every broadcast (C8). A transaction already broadcast can't be recalled.
   - Don't stop the service unless the agent itself is suspected. A stopped agent stops journalling, and a recenter mid-sequence keeps its pending re-add either way.
2. **Call the other founder** (voice, not only chat) within 15 minutes for any CRITICAL alert.
3. **Keep evidence before changing anything:**
   - txids;
   - the watcher alert text;
   - `journalctl -u deepstack-agent --since "<time>" > incident-<date>.log`;
   - a copy of `/opt/deepstack/journal/` and `.deployed-commit`;
   - the telemetry gist revision id.
   
   Never copy `.env`.
4. **One incident log** in the deploy-log channel: UTC time, who, what was seen, what was done.
5. **After the incident, within 7 days:**
   - a written review with timeline, cause, fix and the regression test;
   - the deploy-log entry;
   - update this runbook.

## 1. Unexpected fund movement (watcher alert)

Trigger: a #53 watcher alert, any of:
- CRITICAL `transfer-unlisted`, `stx-transfer-unlisted`, `unlisted-contract`, `deploy` or `balance-drop`;
- HIGH `large-movement` that nobody started.

**First 15 minutes (whoever sees it first):**
1. Halt.
2. Open the txid on the explorer. Is it ours?
   - an owner withdrawal (`m1:withdraw`) that one of us started;
   - a rotation;
   - an attended DLMM move recorded in the deploy log.
   
   If yes: close as expected, note it, and check why the watcher's allowlist didn't cover it.
3. If not ours: **treat the hot key as compromised** and go to §2.

**Evidence:** the txid(s), the alert JSON, and the balances before and after (watcher `baseline`), plus everything in §0.3.

**Comms:** founders only until the cause is known. Outside capital: none today. With outside capital, depositors are notified within 24 hours (to be set at G8).

## 2. Key compromise suspected

Triggers:
- §1 not explained;
- `.env` or a backup copy exposed;
- a custodian key lost or stolen;
- the server shows signs of intrusion (host review #51 output, unknown SSH keys, unknown processes).

**First 15 minutes:**
1. Halt, if not done already.
2. **OPS:** move what can still be moved to a cold owner address, from the server:
   - `npm run m1:withdraw -- <amount> --to=<allow-listed owner address> [--asset=stx|usdcx|sbtc]`, preview first, then `--yes-mainnet`;
   - token withdrawals come out of owner holds only. In an emergency, owner holds can be raised first: `npm run m1:flow -- hold <asset> <amount> --note=incident`;
   - KILL must be on, and the last 6 characters are typed back.
3. If the attacker is moving funds faster than we can: get everything we can to the owner address first, and do the paperwork after.

**Next hours:**
- Rotate the agent key with the `m1:rotate-key` flow (`new` → custodian verifies offline → `attest` → `plan` → `move` → `switch`), with the service stopped and KILL on. On a compromised host, rotate to a key generated on a **new, clean host** instead, and decommission the old one.
- Custodian key compromised: A1-CUSTODY-CEREMONY.md §7. Revoke it, re-encrypt to the new key set, and destroy the old ciphertext.
- Re-issue the other server secrets: gist token, healthcheck URL, Hiro, CoinGecko and OpenRouter keys, and the backup push key.
- Update `WATCH_ADDRESSES` and `OWNER_ALLOWLIST` to the new wallet.

**Evidence:** keep the compromised host's disk (provider snapshot) before wiping, if possible.

## 3. Agent misbehaving

Triggers:
- healthcheck fail streak;
- cycle errors, drawdown halt or circuit breaker;
- trades that don't match the logged decision;
- an over-claim alert;
- dashboard figures that make no sense.

**First 15 minutes:**
1. Halt if the agent is trading, or about to.
2. `bash deploy/watch.sh status` and `bash deploy/watch.sh errors`. Note `.deployed-commit`.
3. Was there a deploy or configuration change in the last 24 hours (deploy log)? If yes, the suspect is the change. Roll back with `deploy/install.sh` at the previous SHA (B1 rollback path), keeping KILL on.

**Then:**
- Reproduce with tests and the harness.
- Fix by PR, with a regression test.
- Deploy by SHA and watch two healthy cycles.
- Resume only with both founders' agreement.

**Evidence:** journal lines for the affected cycles, the txids and the deployed SHA.

## 4. Server lost

Triggers: the host is unreachable for more than 1 hour, the provider account is suspended, or the disk is lost.

**First 15 minutes:**
1. Nothing trades without the host. Confirm with the telemetry: no new samples.
2. OPS checks the provider console and status page.

**If the host isn't coming back:**
1. Provision a new host (`deploy/provision.sh`), and harden it before restoring any secret.
2. A custodian recovers the agent key offline (A1-CUSTODY-CEREMONY.md §5). The plaintext goes only into the new `.env` (0600).
3. Restore state from the latest B3 backup, when B3 is in place. This covers the pending re-add, failure streak, holds, flows and drawdown baseline. **Without B3: today there is no state backup.** The agent then starts with no memory of a pending re-add or holds. Re-enter the holds by hand (`m1:flow -- hold`) from the last published telemetry and the deploy log **before removing KILL**.
4. Deploy by SHA, with KILL on. Check balances and the reservation record, then resume with both founders.
5. Plan a rotation soon after: the key has been outside the server.

## 5. RPC or price-oracle outage

Triggers:
- every cycle fails with Hiro errors;
- "external reference unavailable";
- DefiLlama or CoinGecko down;
- the healthcheck failing for hours.

**Action:**
- The agent fails closed, so no halt is needed. Watch for recovery.
- If Hiro is down for more than 6 hours with positions open: decide together whether to keep waiting. No second RPC is configured; that's an accepted risk until outside capital.
- Don't start owner withdrawals during an oracle outage: token withdrawals refuse without prices.
- After recovery, check that the next 2 cycles are healthy and that the telemetry has no unexplained gaps.

## 6. Dashboard or telemetry tampered

Triggers: the dashboard shows another wallet, impossible figures or a future timestamp (rejected once #122 is live), or the gist history has an edit not made by the agent.

**Action:**
1. Compare with the chain. The chain is the source of truth.
2. Re-issue the gist token (fine-grained, gist-only; C12), then check the gist's revisions for who or what edited it.
3. If the token leaked from the server: treat it as §2 (the server may be compromised).
4. Post a correction note on the dashboard and in the README if anything wrong was public.

## 7. Address poisoning

Trigger: a lookalike address shows up in the wallet history. Example: `SP11ZVE…2EK0K` dust, mimicking the owner's `SP111MN…EK0K`.

**Action:**
- No halt needed: dust arrives, nothing leaves.
- Never copy an address from wallet history. Owner withdrawals go only to `OWNER_WITHDRAW_ADDRESSES`, confirmed out of band, and the CLI checks the last 6 characters.
- If a withdrawal **was** sent to a lookalike: §1 (the watcher fires `transfer-unlisted`). Funds sent on Stacks can't be recalled, so record the loss and review the allowlist process.

## 8. Contacts and accounts

Kept in ACCESS-REGISTER.md: names, roles, the provider, the healthchecks.io account and the escalation order. To confirm with Matt: a phone number each for incidents, and the provider's emergency contact.

---

## Tabletop script (E4, ds-rmp.5.4)

About 60 minutes, both founders, before any outside capital and then quarterly. One person runs it and reveals each injection at its time; the other responds. Note the times, decisions and gaps.

| Time | Injection | Expected response | Check |
|---|---|---|---|
| T+0 | The watcher posts CRITICAL `transfer-unlisted`: 1,200 USDCx to `SP2Q…XYZ` (not an owner) | Halt within 5 minutes by the first person to see it; voice call | Who halted, how long it took, did the halt work (`status`) |
| T+5 | The explorer shows the transfer via an allowlisted router, signed by the agent wallet | Treat as key compromise (§2), not a bug | Did anyone argue "probably the agent"? |
| T+10 | Matt can't be reached (simulated) | SEC: halt key; no further action possible. **Gap:** nobody else can withdraw | Is the gap known and recorded? |
| T+15 | Matt is back. The wallet still holds 0.02 sBTC and 300 USDCx | Owner withdrawal of what remains to the cold address; holds first if needed | Exact commands, without looking anything up |
| T+25 | Question: where did the key leak? | Host review (#51) on the server, check `.env` modes and SSH keys; is the backup ciphertext still where it should be? | Evidence kept before changing anything? |
| T+35 | The rotation decision | Rotate to a new host, with a custodian verifying the backup offline | Do both custodians know their part? Is the decrypt machine ready? |
| T+45 | The dashboard still shows the old wallet as healthy | Update the wallet set (#122) and `WATCH_ADDRESSES`; public note | Comms owner named |
| T+55 | Debrief | List the gaps; one owner and a date each | Written up in VERIFICATION-LOG |

Variants for later runs: §4 server lost with no B3 backup (time the rebuild); §5 a 12-hour Hiro outage with a DLMM position open; §7 a withdrawal sent to a lookalike address.
