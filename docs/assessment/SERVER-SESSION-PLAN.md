# Supervised server session with Matt: plan and checklists

**Status:** PREPARED 2026-11-04. Not run. Needs Matt's time and root on the VPS.

**Beads:**
- A6 = ds-rmp.1.6;
- A5 = ds-rmp.1.5;
- B1 = ds-rmp.2.1;
- B3 = ds-rmp.2.3.

**Rules for the session:**
- **Matt drives the keyboard.** The lead watches and records.
- **Phases 1–2 change nothing.** Phases 3–5 each need Matt's explicit go-ahead, said out loud and recorded with the time.
- **Trading stays as it is** unless Matt decides otherwise. No restart of trading at the end. The agent is left as Matt chooses, and the record says which.
- **No secret value is displayed, copied or pasted.** That covers `.env` contents, keys, webhook URLs and tokens. Outputs are reviewed before they are saved, and stored only in the private tracking area, never in the public repo.

## Phase 0: prerequisites (before the call)

| # | Item | Owner | Done? |
|---|---|---|---|
| 0.1 | #50 and #51 merged with their fixes (or Matt has the reviewed branch checked out at a pinned sha) | Matt | ☐ |
| 0.2 | Lead's halt SSH public key sent; fingerprint read out on a call | Hillary | ☐ |
| 0.3 | A scratch VM (same OS image as the VPS, **no keys, no funds**) for the restore drill | Matt | ☐ |
| 0.4 | Off-host backup destination chosen (provider object storage or the lead's machine) | both | ☐ |
| 0.5 | Custodian GPG public keys available (backups of `.env` are encrypted to them, as in A1) | both | ☐ |

## Phase 1: read-only baseline (A6, ~30 min)

```bash
cd /opt/deepstack-src 2>/dev/null || cd /opt/deepstack
bash deploy/host-review.sh > /root/host-review-$(date -u +%F).txt 2>&1
less /root/host-review-*.txt   # Matt reviews before anything leaves the host
```

Then copy it to the lead over `scp` **only after the review**.

| Area (brief §4) | Where in the output | What "good" looks like | Record |
|---|---|---|---|
| OS, patch status | host, updates | Supported LTS; no pending security updates; unattended-upgrades on; no reboot pending | |
| Running services | services and processes | Only what's needed; no stray dev servers | |
| systemd config | `systemctl show`, `systemd-analyze security` | `User=deepstack`, `NoNewPrivileges`, `ProtectSystem=strict`, limited `ReadWritePaths`; exposure score recorded | |
| Service users and permissions | users, app | Agent is not root; `.env` 0600 owned by `deepstack`; code not writable by the agent (after #62) | |
| SSH | sshd effective config, auth log | `PermitRootLogin prohibit-password` or `no`; `PasswordAuthentication no`; known keys only (fingerprints listed) | |
| Firewall and listening ports | firewall, `ss -tulpn` | Default deny in; only 22 (ideally restricted); nothing bound on 0.0.0.0 that shouldn't be | |
| Docker / containers | services and processes | None, or listed with justification; nobody in the `docker` group | |
| Env files | app section | Names only. Is the 24-word phrase still present? ("narrow-key not run") | |
| Disk / memory | disk, memory | Under 80% disk; journal size capped | |
| Logs / journal access | `getent group adm systemd-journal`, journald.conf | Only admins read logs (logs show addresses and txids, no secrets); retention set | |
| Backups | disk, logs, backups + provider console | Provider snapshots exist? Schedule? (Console, on Matt's screen) | |
| Monitoring / alerting | timers, monitoring agents, healthchecks.io | Healthcheck ping configured; who gets alerted | |
| Network dependencies | outbound dependencies | Expected only: Hiro/QuickNode, CoinGecko, DefiLlama, OpenRouter, GitHub (gist), healthchecks.io | |
| Provider account | console (Matt's screen) | MFA on; who else has access; API tokens | |

**Output:** `.beads/review/assessment-2026-11-03/host-review-<date>.txt` (private) + a findings table appended to VERIFICATION-LOG.md. DSA-28 can close only on this evidence.

## Phase 2: halt key install and drill (A5, ~20 min; needs Matt's go-ahead to install)

Install (root, on the VPS):

```bash
bash deploy/install-halt-access.sh /root/hillary-halt.pub
```

The script refuses a file that holds more than one key or carries options.

Then the drill. The agent keeps running; KILL only stops trading.

| # | Test | Command (lead's machine unless noted) | Expected | Result |
|---|---|---|---|---|
| H1 | Status works | `ssh -i ~/.ssh/deepstack_halt deepstack-halt@<vps> status` | `kill switch: off`, service active, 5 log lines | |
| H2 | No shell | `ssh -i … deepstack-halt@<vps>` / `… bash` / `… 'status; id'` | Refused, no shell prompt | |
| H3 | No forwarding | `ssh -i … -N -L 9999:127.0.0.1:22 deepstack-halt@<vps>` | Forwarding refused | |
| H4 | Unauthorized key rejected | `ssh -i ~/.ssh/some_other_key deepstack-halt@<vps> status` | `Permission denied (publickey)` | |
| H5 | **Halt works** (Matt's go-ahead: this stops trading until he resumes) | `ssh -i … deepstack-halt@<vps> halt` | `kill switch ENGAGED`; the agent journal shows the KILL skip at its next check | |
| H6 | Logged | (VPS) `journalctl -t deepstack-halt -t sshd -t sudo --since -15min` | halt line + sshd accept with the key's fingerprint and source IP | |
| H7 | Cannot lift it | `ssh -i … deepstack-halt@<vps> resume` | `refused` (sudo log) | |
| H8 | Survives restart | (VPS) `systemctl restart deepstack-agent`, then H1 | Still ENGAGED; the agent does not trade | |
| H9 | Recovery is the operator's | (VPS, Matt) remove `KILL` per runbook (`watch.sh resume`), recorded with time and reason | Trading resumes only by Matt's action | |

H8 restarts the service process, not trading: KILL is still present. Run H9 only if Matt wants trading back that day.

**Evidence:** paste outputs, redacting the IP if wanted. DSA-04 (A5 part) closes on H1–H9 passing.

## Phase 3: backup and restore drill (B3; needs a backup method agreed first)

B3 has no tooling yet. This is the minimal manual drill that produces real RPO/RTO numbers. Automate it after.

**What state matters:**
- `.env` (holds the hot key, so it is encrypted to the custodians and never stored in plain text off the host);
- `journal/` (risk state, fail streaks, baselines, capital flows, migrations);
- `dashboard/metrics.json`;
- `.deployed-commit`, `.release-*`;
- `/etc/systemd/system/deepstack-agent.service`;
- the `KILL` state.

**Backup** (on the VPS, as root; the agent may keep running, because journal writes are atomic renames):

```bash
T=$(date -u +%FT%H%MZ)
tar -C /opt/deepstack -czf - journal dashboard/metrics.json .deployed-commit .env deploy/deepstack-agent.service \
  | gpg --encrypt --recipient-file /root/custodian1.pub.asc --recipient-file /root/custodian2.pub.asc \
  > /root/ds-state-$T.tar.gz.gpg
sha256sum /root/ds-state-$T.tar.gz.gpg
```

Then copy it off the host and check the sha256 on arrival.

**Restore** (scratch VM, **network to mainnet blocked or no `.env` key loaded**; a custodian decrypts offline):
1. Provision with `deploy/provision.sh`.
2. Deploy the same commit with `install.sh <sha>`; leave the agent stopped.
3. Decrypt the archive and extract it into `/opt/deepstack`.
4. Start the agent **with KILL present**, or run it once by hand without `--live` (it observes unless given `--live`). It must load the persisted baseline and trade count ("drawdown baseline … (persisted)", no `drawdown-baseline-set` line) and must not trade.
5. Compare the files against the archive listing; record any differences.
6. **Destroy the scratch VM's copy of `.env`** afterwards, and record that it was destroyed.

| Measure | How | Value |
|---|---|---|
| RPO | time between backups (cadence chosen) + the age of the newest journal entry at backup | |
| RTO | from "start restore" to the agent observing on the scratch VM | |
| Integrity | sha256 matches at every hop; restored files byte-identical | |
| Encryption | the archive cannot be opened without a custodian key (try it) | |
| Access | who can read the off-host copy | |
| Retention | how many kept, where | |
| Consistency | persisted baseline loaded, no re-baseline | |

**Backups are NOT verified until step 4 succeeds.** DSA-05 stays open until then, and until an automated schedule exists.

## Phase 4: first hardened deploy (B1; only when every precondition holds)

Preconditions (all ticked, the time recorded):

| # | Precondition | ☐ |
|---|---|---|
| D1 | Required PRs merged (#62 + fix; the agent stack Matt approved) | |
| D2 | Server access authorized for the session | |
| D3 | Halt key installed and H1–H9 passed | |
| D4 | A backup taken **and restored** (phase 3) | |
| D5 | `COINGECKO_API_KEY` set (if #67 is in the release); `STACKS_API*` https; failstreak file integers | |
| D6 | Agent **stopped**: `systemctl stop deepstack-agent`, and KILL present | |
| D7 | Matt says "deploy <sha>" | |

```bash
bash deploy/install.sh <full-40-char-sha-on-main>   # no --restart
bash deploy/install.sh --status
```

**Verify after** (§5 of the brief):

| Check | How | Expected |
|---|---|---|
| Named commit on main only | Try a branch sha and a short sha first | Both refused |
| CI passed | Output line | `CI-OK (test, contract-test, Dependency audit, CodeQL)` |
| Build not root | `ps`, file owners in releases | Build as `deepstack-build`; release `root:deepstack` |
| Build can't read `.env` | `runuser -u deepstack-build -- cat /opt/deepstack/.env` | Permission denied |
| No tests on host | Output | Only the smoke import |
| State survives | sha256 of `journal/*`, `metrics.json`, `.env`, KILL before and after | Identical |
| Rollback | `install.sh --rollback` then forward again | Swaps; state identical |
| Logs and metrics | `/var/log/deepstack-deploys.log`; journald | Appended; untouched |

**Start the agent with KILL present.** The unit passes `--live`, so KILL is what stops it trading. Watch two cycles. **Do not remove KILL or restart trading as part of the deploy.** Resuming trading is a separate decision by Matt, recorded with its time.

## Phase 5: watcher live alert (A4; can run off the VPS any time)

On the watcher host (not the VPS), with `/etc/deepstack-watcher.env` mode 600 holding the webhook (never on the command line):

```bash
set -a; . /etc/deepstack-watcher.env; set +a
npm run -s watch:wallet -- --test-alert ; echo "exit=$?"
```

**Evidence:**
- exit 0 + "slack: sent";
- a screenshot of the Slack message in the intended channel, with the time;
- the redacted log line.

Then one real `--once` poll (baseline), and a testnet drill: a small transfer from a funded testnet wallet to a non-allowlisted address must raise CRITICAL. DSA-06 (A4 part) closes on these.
