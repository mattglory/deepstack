> Annex to the 2026-11-03 assessment. Working notes from a read-only discovery pass at `690c5b0`. Findings here are consolidated, verified and ranked in [../RISK-REGISTER.md](../RISK-REGISTER.md); where they differ, the register wins. Paths under `scratchpad/` are local evidence copied to `.beads/review/assessment-2026-11-03/` (git-excluded).

# DeepStack: DevOps / operations / documentation-consistency assessment

Repo: /home/unixx/Desktop/Workspace/Matt/deepstack at HEAD 690c5b0 (2026-11-01). Assessed 2026-11-02 23:25 UTC (host clock), read-only.
Legend: **VERIFIED** = checked in code, live HTTP, git or GitHub API. **DOCUMENTED** = stated in docs only. **UNKNOWN** = not determinable from the repo or public endpoints.

Nothing was modified. There was no ssh and no signing. Live checks were a handful of GETs: the dashboard, its two metrics sources, and Hiro txs, balances and mempool for SP23PF…WK60. GitHub checks were read-only `gh api`, `gh pr list` and `gh issue list`.

---

## 0. Headline conclusions

1. **The agent is live.** VERIFIED: the gist mirror's last sample is 2026-11-02T23:09:53Z, about 16 minutes before the check. It reports `deployedCommit: d83988b` (PR #46). HEAD 690c5b0 is a docs-only merge, so the deployed code matches main. The 2000 retained samples (2026-09-21 to 2026-11-02) have **no gap over 65 minutes**. The last on-chain tx sent by the agent was **2026-10-27 14:25 UTC** (add-liquidity, success). The mempool is empty. The wallet still holds all positions, so **the planned key rotation has not been run on mainnet** (consistent with "around 5 November" in the 2026-10-29 email).
2. **The public dashboard's uptime tile is now wrong, and nothing in the docs says so.** VERIFIED: `MAX_SAMPLES=2000` (metrics.ts:55). The agent kept running after the pilot closed, so samples before 2026-09-21 have rolled off. The dashboard computes uptime as `samples since pilotStartedAt / expected since pilotStartedAt` (index.html:499,527-530). `pilotStartedAt` is 2026-08-28 and there is no pilot end, so that gives 2000/3173, about **63.0%**. The README and PILOT_RESULTS say 97.3%. The same truncation means "`npm run m2:pnl` regenerates the headline numbers from journal/*.jsonl and dashboard/metrics.json" (PILOT_RESULTS.md:241) no longer holds for metrics.json. Only the VPS journal (and any laptop `watch.sh sync` copy) still covers the pilot window.
3. **Deploy is a manual `git pull` of unprotected `main` as root, followed by `npm install`.** VERIFIED: `protected: false` with no rulesets. Nothing pins, verifies or signs the commit. CI does not gate deploys. `npm install` (not `npm ci`) runs as root on the hot-wallet host, with lifecycle scripts (esbuild postinstall) and caret ranges. It also runs the test suite in the live directory, as root, next to the live `.env`. There is no staging host, no IaC and no rollback procedure.
4. **There is no documented backup of the key or the host state and no DR runbook.** The only backup mechanism is `watch.sh sync`: manual, laptop-side, journal and metrics only. RPO and RTO are undefined. Seed or key custody is UNKNOWN.
5. **Alerting covers liveness, not funds.** VERIFIED: healthchecks.io gets `ok`/`fail` pings, but nothing alerts on unexpected outgoing transfers from the hot wallet, a KILL engagement, safety halts, XYK broadcast aborts or the max-trades ceiling. There are no on-call or escalation definitions.

---

## A. Infrastructure inventory

| Component | What | Evidence | Status |
|---|---|---|---|
| Host | Single VPS. Provider not stated; docs suggest "Hetzner CX22 or DigitalOcean $6". | PILOT_DEPLOY.md:71-73 | Provider **UNKNOWN** |
| OS | "fresh Debian/Ubuntu" (apt, nodesource) | provision.sh:2,23-24 | Distro/version UNKNOWN |
| Runtime | Node 22 via `curl https://deb.nodesource.com/setup_22.x \| bash -` as root | provision.sh:22-25 | DOCUMENTED |
| Service | systemd `deepstack-agent`, user `deepstack`, `Restart=always`, `StartLimitIntervalSec=0`, `ProtectSystem=strict`, `ReadWritePaths=/opt/deepstack/journal /opt/deepstack/dashboard` | deploy/deepstack-agent.service:20-59 | DOCUMENTED (unit in repo); host state UNKNOWN |
| Firewall | ufw: OpenSSH in, all else denied inbound. No egress filtering. | provision.sh:39-42 | DOCUMENTED |
| SSH | `PasswordAuthentication no`, `PermitRootLogin prohibit-password`, so **root login with a key stays enabled** and all ops tooling uses `root@` (watch.sh:11,16; PILOT_DEPLOY.md:110-111). No fail2ban, no non-root admin, no 2FA, no port change. | provision.sh:35-37 | DOCUMENTED |
| Patching | unattended-upgrades (security). Reboot policy unspecified. | provision.sh:44-46 | DOCUMENTED |
| Host address | Deliberately kept out of the repo (`PILOT_HOST` in the laptop `.env`) | watch.sh:11-17 | UNKNOWN (by design) |
| DNS/domains | No custom domain. Dashboard is a `*.vercel.app` subdomain. | README.md:19 | VERIFIED |
| Dashboard | Static single file on Vercel. `.vercel` is gitignored (dashboard/.gitignore), which suggests deploys by Vercel CLI from a laptop. Git integration and who holds the Vercel account are UNKNOWN. The live HTML is **byte-identical** to the repo's dashboard/index.html. | live GET 200, 44,922 B, `diff` clean | VERIFIED |
| Metrics mirror | Agent PATCHes `metrics.json` to gist `mattglory/1a5267…849f` each cycle with a classic PAT (gist scope). The dashboard reads the raw URL (index.html:163). The "secret" gist is effectively public because its raw URL is in the public HTML (harmless: the data is public anyway). A classic `gist` scope covers **every gist on the account**, not just this one. | publish.ts:35-67; live GET 200, 675 KB | VERIFIED |
| Same-origin metrics | Vercel's `/metrics.json` is the committed 2026-07-21 snapshot (37 samples), used only as a fallback | live GET | VERIFIED |
| Dead-man's switch | healthchecks.io (30 min period, 15 min grace) via `HEALTHCHECK_URL` | journal.ts:37-45; PILOT_DEPLOY.md §5 | Code VERIFIED; check existence and integrations **UNKNOWN** |
| Chain RPC | Hiro mainnet, with `HIRO_API_KEY` (a paid plan after the 2026-09-15 quota incident) and optional `STACKS_API_FALLBACKS` (QuickNode suggested). Failover with timeouts in rpc.ts. Some CLIs bypass the failover (e.g. rotate-key-cli.ts:79-83,110-119 calls `apiBase()` directly, with no timeout on the balance fetch). | rpc.ts:25,78-85; PILOT_RESULTS.md:166-173 | Whether a fallback is configured is **UNKNOWN** |
| Price oracle | CoinGecko (`COINGECKO_API_KEY` optional; 403s without it, found 2026-09-29) | .env.example:36-41; SAFETY_CONTROLS §5 | Key configured UNKNOWN |
| AI tuner | OpenRouter (`OPENROUTER_API_KEY`, model `~anthropic/claude-sonnet-latest`, a floating alias) | .env.example:27-28 | DOCUMENTED |
| Bitflow | Public ticker API gateway | .env.example:5 | DOCUMENTED |
| Env separation | Network is a `.env` flag (`STACKS_NETWORK`, default testnet). Testnet rehearsals ran by flipping the flag, apparently on the same tooling (key rotation, 2026-10-30, PILOT_DEPLOY.md:61-67). Whether that was on the production VPS or another host is UNKNOWN. **There is no staging or canary host for the agent.** | wallet.ts:34-40 | VERIFIED (no staging artefacts) |
| IaC | None: no Terraform, Ansible, Docker, cloud-init or Vercel config. Two imperative bash scripts. | `git ls-files` | VERIFIED |
| Reproducibility | Partial. provision.sh and install.sh rebuild the software. But the production `.env` cannot be reproduced from the repo: **about 60 env vars read by the code are not in .env.example**, including live-critical ones such as `DLMM_LIVE`, `DLMM_OBSERVE_PAIR`, `DLMM_PIN_HALF_WIDTH`, `HIRO_API_KEY`, `OWNER_WITHDRAW_ADDRESSES`, `STX_FEE_RESERVE`, `MAX_POOL_SHARE_BPS`, `ALLOCATION_MODE`, plus key-bearing `STRATEGY_PRIVATE_KEY` and `MS_KEY_1`. Node major is pinned (22) but not the minor. Dependencies resolve fresh (see B). | grep `process.env` vs .env.example | VERIFIED |

## B. Deployment lifecycle

**Flow (deploy/install.sh, run as root):**
1. Asserts it is root and that the service user exists (install.sh:13-14).
2. `git clone` or `git pull --ff-only` of `https://github.com/mattglory/deepstack.git` into `/opt/deepstack-src` (install.sh:16-21). This deploys **whatever is on main's tip**, with no tag, SHA pin, signature check or CI-status check. PILOT_DEPLOY.md:90 also recommends `curl …/main/deploy/install.sh | bash`.
3. `rsync -a --delete` to `/opt/deepstack`, excluding `.git`, `node_modules`, `.env*`, `journal`, `dashboard/metrics.json` and `KILL` (install.sh:29-32). The KILL exclusion was added on 2026-10-27 because a deploy used to silently resume a paused agent (install.sh:24-25).
4. Stamps `.deployed-commit` (install.sh:37), which shows up in metrics and the dashboard footer. This is good for traceability, and live shows `d83988b`.
5. `npm install --no-fund --no-audit` **as root** (install.sh:41), then `npm test` and `npm run typecheck` **as root, in the live directory** next to the real `.env`, `journal/` and `KILL`, then `chown -R` (install.sh:42-44).
   - `npm install` rather than `npm ci` means the lockfile is not enforced. package.json uses caret ranges (`^7.6.0`, `typescript ^7.0.2`, etc.), so the host can resolve different versions from the CI-tested lockfile, and it can rewrite package-lock.json in /opt/deepstack. The 2026-10-29 email (item 1) already raised this. It is still open at HEAD.
   - Lifecycle scripts run as root: package-lock has `hasInstallScript` for `esbuild` (pulled in by tsx) and `fsevents`. Any compromised transitive package would run as root on the hot-wallet host. `--ignore-scripts` is not used.
   - Tests in the live directory: a test leaking into live state has already happened once. PR #36 (2026-10-27) "isolate the publish test from the live owner-flow file". publish.test.ts:16-20 now redirects paths, but this is a property each test has to maintain; no sandbox enforces it.
6. Copies the unit file and runs `daemon-reload`. It does **not restart** the service (install.sh:46-48). So after an update the old code keeps running until someone restarts it by hand. The runbook does not say so explicitly: PILOT_DEPLOY.md:93-96 calls re-running "the update path".
7. Known first-install defect (DOCUMENTED in the 2026-10-29 email, VERIFIED in code): install.sh never creates `/opt/deepstack/journal`, yet the unit lists it in `ReadWritePaths` without a `-` prefix. systemd refuses to start (226/NAMESPACE) if it is missing. The documented dress rehearsal (install.sh:58-60) runs the agent as `deepstack` first, which creates it, so it works only if that step is followed.

**Rollback:** none documented. The implicit path is `git -C /opt/deepstack-src checkout <old>` then rerunning the rsync part. But `install.sh` always `git pull`s first, and a detached HEAD makes `pull --ff-only` fail, so there is no scripted way back. No previous release directory or symlink swap is kept.

**Approval and separation of duties:** no environments, approvals or deploy keys (only the GitHub "copilot" environment exists). Anyone with root ssh can deploy. Who has root keys is UNKNOWN; in practice it appears to be the single owner (Matt). One person writes, merges and deploys.

**CI (.github/workflows):**
- `ci.yml`: on push to main and on PRs: `npm ci`, typecheck and tests, plus the Clarinet contract tests. **There is no `permissions:` block** in ci.yml, so the token gets the repo default (UNKNOWN whether read-only).
- `security.yml`: `npm audit --audit-level=high` (root and clarinet), CodeQL (with explicit least-privilege permissions on that job only), weekly cron. The last scheduled run was 2026-11-02 and succeeded (VERIFIED via the API).
- Actions are pinned by **major tag**, not SHA (`actions/checkout@v7`, `setup-node@v7`, `codeql-action/*@v4`). Dependabot does update github-actions weekly (dependabot.yml:24-27).
- **CI does not gate deploys.** The branch is unprotected (see G), so a red or unreviewed commit on main can be pulled to production. install.sh's local test run is the only gate, and it runs after deps are already installed as root.

## C. Secrets and key management on the host

`.env` at `/opt/deepstack/.env`, delivered by scp, `chown deepstack`, `chmod 600` (PILOT_DEPLOY.md:110-111; install.sh:54-55). Contents, per .env.example and the runbook:

| Secret | Purpose | Blast radius |
|---|---|---|
| `STACKS_PRIVATE_KEY` | Agent hot key (hex key, or a 12/24-word phrase before narrow-key) | All agent funds (on-chain today: ~49.97 STX, XYK LP 13.97M base units, DLMM LP, ~64.0 USDCx, 140 sats sBTC; VERIFIED via Hiro) |
| `METRICS_GIST_TOKEN` | Classic PAT, `gist` scope | Every gist on the account (read and write) |
| `OPENROUTER_API_KEY` | AI tuner | Billing abuse |
| `HEALTHCHECK_URL` | Ping URL | Spoofed "ok" pings could mask an outage |
| `HIRO_API_KEY`, `COINGECKO_API_KEY`, `STACKS_API_FALLBACKS` (token in the URL) | Data providers | Quota or billing |
| Possibly `STRATEGY_PRIVATE_KEY`, `MS_KEY_1` | vault-v2 CLIs (vault-v2-cli.ts:102; multisig CLI) | Whether these are on the VPS is UNKNOWN. A multisig signer key on the hot host would undercut the 2-of-3. |
| Transient: `.env.rotation`, `.env.pre-rotation`, `.env.phrase-backup` | Rotation and narrowing backups | Full old or new key until removed |

- **Key state:** the key was once on the server as a recovery phrase and was **imported into a browser wallet** (rotate-key-cli.ts:4-6). `m1:narrow-key` (PR #41, 2026-10-27) replaces the phrase with the single account key (narrow-key-cli.ts). Whether it has been run on the VPS is UNKNOWN; deepstack-agent.service:46 and PILOT_DEPLOY.md:7 still say "seed phrase". The **rotation tool** (PR #43) was rehearsed on testnet on 2026-10-30 (PILOT_DEPLOY.md:61-67). **Mainnet rotation is not done**: the agent address is unchanged, the wallet still holds positions and metrics has no `walletMigrations` (VERIFIED).
- **The "shred" is best-effort only:** an overwrite then unlink (narrow-key-cli.ts:34-35; rotate-key-cli.ts:72-76). On journaling or CoW filesystems and SSD-backed VPS disks this does not reliably destroy the data. VPS snapshots or provider backups, if enabled, would also keep old `.env` copies (UNKNOWN).
- **Rotation scope gap** (already raised in the 2026-10-29 email): if `OWNER_WITHDRAW_ADDRESSES` or a multisig signer derive from the old phrase, rotating the agent key alone leaves exposure.
- **Secrets at rest:** a plaintext file. No KMS, HSM or remote signer. No secret rotation schedule ("no fixed rotation schedule during the pilot", PILOT_DEPLOY.md:30-33, now outdated since the pilot ended). No PAT expiry tracking ("no expiry longer than the pilot needs", §5b, an expired PAT would only show up as /fail pings).
- **Kill switch mechanics (VERIFIED):** `existsSync("KILL")` (cwd-relative) or `KILL_SWITCH=1`, evaluated inside `assessSafety()` once per cycle (safety.ts:85; agent-cli.ts:755). It covers XYK and DLMM (shared result). Engage or clear with `watch.sh kill` / `watch.sh resume` (root over ssh, watch.sh:53-58). Install now preserves it (install.sh:31). It does **not** take effect "instantly": the latency is up to one interval (30 minutes) plus any in-flight cycle. It does not stop the process or telemetry (by design), it raises **no alert**, and `KILL_SWITCH=1` needs a restart.

## D. Observability and incident response

- **Logging:** stdout and stderr go to journald (`SyslogIdentifier=deepstack`, unit:42-44). Log retention depends on journald defaults (UNKNOWN). There is no remote log shipping.
- **Decision journal:** `journal/YYYY-MM-DD.jsonl`, append-only, one file per day, never rotated or pruned (journal.ts:18-27). Write failures are swallowed with a warning, so a full disk silently stops evidence collection.
- **Telemetry:** `dashboard/metrics.json`, capped at 2000 samples (~41.7 days at 30 minutes), pushed to the gist (see headline 2).
- **Alerting paths (VERIFIED):**
  - Cycle throws: `/fail` (agent-cli.ts:885-889).
  - DLMM failure, flash failure or a gist publish failure while configured: `/fail` (agent-cli.ts:867-878).
  - Process dead or host down: no ping, alert after 45 minutes.
  - **No alert:** XYK broadcast abort (`broadcastResult` returns false, agent-cli.ts:263-275, and is not wired to the ping); safety halts (divergence, drawdown, pool paused, missing oracle); KILL engaged; circuit-breaker freeze (it surfaces only through the underlying cycle failures); the DLMM fail-streak stop after its first fail ping; `--max-trades` reached ("observe-only now", agent-cli.ts:902); low STX fee reserve; **any unexpected outgoing transfer from the hot wallet** (no independent on-chain watcher); disk full; journal write failures; host compromise.
  - Whether healthchecks.io has a working email or Telegram integration: UNKNOWN (PILOT_DEPLOY.md:149 says it must).
- **Runbooks:** PILOT_DEPLOY.md §6-7 (start, verify, run, kill), §1 (rotation, step by step), watch.sh (status, logs, errors, report, sync, kill, resume). The watch.sh usage line (watch.sh:60) omits `report`, `sync` and `pilot-start`. install.sh:61 says `journalctl -u deepstack -f`, but the unit is `deepstack-agent`, so the command shows nothing. There is no incident-response runbook (suspected compromise, oracle halt, RPC outage, gist token expiry), no on-call, no escalation and no second operator. The 2026-09-21 incident ran about 7 hours "before a human noticed from logs alone" (agent-cli.ts:872-874).
- **Incidents documented (dates and sources):**
  - 2026-08-21 drawdown or valuation bug class; 2026-08-28 pilot-start baseline mismatch (agent-cli.ts:129-134; index.html IL notes 2026-08-28 to 09-13, "+3827% incident").
  - 2026-09-11 isolated DLMM re-add abort (1 tx) (PILOT_RESULTS.md:175).
  - 2026-09-15 Hiro API quota exhaustion; a cold-cache zero read triggered a withdraw that failed at the API layer (PILOT_RESULTS.md:166).
  - 2026-09-21 DLMM add failure loop: about 7 hours, 15 failed txs, about 4.5 STX in fees; the kill switch did not cover DLMM at the time (PILOT_RESULTS.md:183).
  - 2026-09-28 DLMM path bypassed `assessSafety()` (found by external review) (PILOT_RESULTS.md:194).
  - 2026-09 stale-commit status message, which led to `.deployed-commit` (install.sh:33-36).
  - 2026-09-29 CoinGecko anonymous 403s (.env.example:36-40).
  - Before 2026-10-27, deploys removed KILL and silently resumed a paused agent (install.sh:24-25).
  - 2026-10-27 Hiro 504 HTML in logs (supervise.ts:51-53); same day, the key found to have been in a browser wallet (rotate-key-cli.ts:4-6); same day, a test touching the live owner-flow file (PR #36).
  - The 10-27 burst of about 20 agent txs (DLMM withdraw, swaps, re-add, XYK adds) matches the PR #38 "chunked resumable rebalance" deployment. Whether it was attended is UNKNOWN.
  - Doc inconsistency: PILOT_RESULTS.md:78 says "the one real incident" while :162 says "Four real incidents".

## E. Data, backup and DR

**State on the host (VERIFIED from code paths):**
- `/opt/deepstack/.env` (the key and all secrets).
- `journal/*.jsonl` (decision history: the only full pilot-window record now).
- `journal/dlmm-failstreak.json`, `journal/flash-failstreak.json` (safety stops, human-cleared).
- `journal/dlmm-pending-readd.json` (exact amounts to re-add after a withdraw; losing it mid-recenter means manual reconstruction).
- `journal/capital-flows.json`, `journal/wallet-migrations.json`, `journal/key-rotation-progress.json`, `journal/experiment.json`.
- `dashboard/metrics.json` (bases, `pilotStartedAt`, baselines; partly mirrored to the gist).
- `KILL`, `.deployed-commit`, the `.env.*` rotation and backup files.

**Backups:** only `watch.sh sync` (watch.sh:41-48): manual, run from the laptop, journal and metrics.json only, "weekly at least". There is no automation and no evidence it has been run. `evidence-backup/` is gitignored and absent from this checkout (VERIFIED). The gist holds a rolling copy of metrics (including capitalFlows and walletMigrations merged in, publish.ts:41-47) but not the journal or the state files. Provider snapshots are UNKNOWN.

**Restore procedure, RPO, RTO:** none documented. Effectively RPO is "since the last manual sync" for the journal and up to 30 minutes for metrics (via the gist). RTO is undefined. A rebuild needs provision, install, a re-created `.env` (60+ undocumented vars) and restored journal state.

**If the VPS is lost:** funds stay on-chain and recovery depends entirely on having the key elsewhere. The documented intent runs the other way: the rotation tool generates a new key that is "never displayed or copied anywhere else" (PILOT_DEPLOY.md:36-37; rotate-key-cli.ts:18). **After rotation, losing the VPS disk means losing the agent key and the funds, unless the operator takes an out-of-band backup, and no doc describes one.** This is the most important DR gap: the security goal (the key exists only on the server) and the recovery goal (survive the loss of the server) conflict, and neither the runbook nor the owner withdrawal path (`m1:withdraw`, server-side) addresses it. The current pre-rotation key is presumably recoverable from the original phrase or the browser wallet (UNKNOWN). Seed or key backup custody: **UNKNOWN / undocumented**.

Also lost with the host: the pending re-add state, the fail-streak stops (a fresh host would re-arm DLMM broadcasts that a human had deliberately left stopped), and the pre-2026-09-21 metrics history.

## F. Documentation vs implementation

| Claim | Where | Reality | Verdict |
|---|---|---|---|
| "Every 30 minutes" | README.md:30,62 | `--interval 1800` (unit:38); live samples about 30 minutes apart, no gap over 65 minutes | Consistent (VERIFIED) |
| "Kill switch: Everything, instantly: one file on the host pauses the agent" | README.md:54 | Takes effect at the next cycle (≤30 minutes). Trading only; telemetry continues. SAFETY_CONTROLS.md:81 also says "immediately". PILOT_DEPLOY.md:224 correctly says "at the next cycle". | **Overstated** |
| "Failure streak stop: repeated failed broadcasts: the venue is switched off until a human resets it" | README.md:55 | True for DLMM and flash (persisted state files, agent-cli.ts:661-675). **XYK has no broadcast fail-streak.** Its circuit breaker counts cycle exceptions and auto-clears (agent-cli.ts:684-687, 746-750). | **Partially true** |
| `--max-trades 60` is a "LIFETIME" cap | unit:35-37; SAFETY_CONTROLS.md:97 "capped per run" | XYK `trades` is an in-memory `let` (agent-cli.ts:652). `Restart=always` resets it, so each restart allows 60 more. DLMM recenters are persisted. | Unit comment **wrong**; open since issue #6 and the 2026-10-29 email |
| "Session drawdown limit (15%) from the session baseline" | SAFETY_CONTROLS.md:84-85 | The baseline is the first snapshot of the process (agent-cli.ts:677,700-701). Every restart re-baselines, so a slow loss across restarts never trips it. | Accurate wording, but a weak control under `Restart=always`; not disclosed |
| Uptime 97.3% | README.md:95; PILOT_RESULTS.md:27,75 | It may well have been true for the window, but it **can no longer be reproduced from metrics.json** (now starts 2026-09-21), and the **live dashboard tile computes about 63.0%** for "pilot" because the window is unbounded and the samples truncated | **Live inconsistency** |
| "Live dashboard" | README.md:19 | Loads (HTTP 200), HTML identical to HEAD, gist fresh, "live" badge (<90 minutes) | VERIFIED |
| "30 min gives ~1440 over a 30-day pilot — the whole run fits" | unit:32-34; metrics.ts:52 | True for 30 days, but the agent is still running at day 115 or so, and the cap silently discards history | Stale assumption |
| install.sh "clones/updates the repo into /opt/deepstack" | PILOT_DEPLOY.md:93 | Clones to /opt/deepstack-src, then rsyncs | Minor |
| Re-running install is "the update path" | PILOT_DEPLOY.md:95 | Does not restart the service, so the old code keeps running | Gap |
| "This box will hold a seed phrase" | PILOT_DEPLOY.md:7; unit:46 | narrow-key exists to remove it | Stale (actual host state UNKNOWN) |
| `journalctl -u deepstack -f` | install.sh:61 | The unit is `deepstack-agent` | Bug |
| "Open issues to settle before 1 September" | PILOT_DEPLOY.md:230-253 | Stale (pilot ended 27 Sep) | Stale |
| Routine rotation: "no fixed schedule during the pilot … revisit if this moves to a standing deployment" | PILOT_DEPLOY.md:30-33 | It is now a standing deployment | Stale |
| 15 unit tests | IMPLEMENTATION_NOTES.md:29,81 | About 299 per the 2026-10-29 email (not re-run here) | Stale |
| "IL-adjusted return baselined from first sample" | IMPLEMENTATION_NOTES.md:97-98 | Now `pilotStartedAt` and the bases (index.html:494-499) | Stale |
| FLASH_REBALANCE "committed deliverable" vs "DELIVERED (2026-07-18)" vs "paused" | FLASH_REBALANCE.md:7,76,90,134 | Self-contradictory status sections (also in the 2026-10-29 email) | Doc-vs-doc |
| HODLMM "❌ first-party Keepers only" / GATED (access) | VENUE_PLAN.md:49,96; VENUE_VETTING.md:71 | README.md:10-11 and VISION.md:66 say a HODLMM position is live on mainnet; Hiro shows `dlmm-liquidity-router-v-1-2` calls | **Contradiction** (stale venue docs) |
| Whitepaper roadmap: DLMM "next" | WHITEPAPER.md:255 | Revision note at :14 says live since August 2026; the table is not updated | Minor |
| PILOT_RESULTS "one real incident" vs "Four real incidents" | :78 vs :162 | — | Doc-vs-doc |
| watch.sh usage | watch.sh:60 | Omits report, sync, pilot-start | Minor |
| .env.example as configuration reference | .env.example | About 60 code-read env vars missing (see A) | Gap |
| SAFETY_CONTROLS "Liveness alerting … optional" | :104-105 | Correct; but "missed pings alert within minutes" is really about 45 minutes (30 + 15 grace) | Minor |

Agent live status (VERIFIED, 2026-11-02 ~23:25 UTC):
- Gist `updated` is 2026-11-02T23:09:53Z, `deployedCommit` d83988b, 2000 samples (first 2026-09-21T14:17:01Z), 331 samples in the last 7 days (the expected count is 336), 25 of 2000 samples with `safe=false`.
- 4 capital flows (2026-10-14, 10-22, 10-27 ×2), no wallet migrations.
- Hiro: 303 total txs. The latest by the agent is 2026-10-27T14:25:18Z (xyk add-liquidity, success). Two inbound token transfers by others on 2026-10-27 10:53. Mempool empty.

## G. Governance and process

- **Commits** (`git log`): 251 total. Glory Matthew 239, Hillaryhardy/unixwhisperer 6, dependabot 6.
  - 177 non-merge first-parent commits on main mean **direct pushes to main were the norm until 2026-10-12**. The last direct first-parent commit was 5901cb7 on 2026-10-12. Every main change since has gone through a PR (#16 to #47).
  - Author commits are unsigned (`%G?` = N on 209). 42 GitHub web-merge commits are signed by GitHub (E: key not available locally).
- **PRs** (47 total, 46 merged, 1 closed): almost all are self-merged by `mattglory`, often the same day or within minutes. 2026-10-27 alone saw 19 PRs merged. **`reviewDecision` is empty on every PR**, so there are no recorded approving reviews. #11-#16 came from the external reviewer (unixwhisperer). Dependabot PRs were merged in bulk; #32 (vitest 5) was closed.
- **Issues** (10 total, all closed): #1-#10 were filed 2026-09-28 by the external reviewer and closed by 2026-10-02. Some closed issues are only partly resolved at HEAD: #6 (the XYK lifetime trade ceiling still resets on restart) and #8 (journal dir still not created by install.sh). No open issues track the backlog. Open work lives in `.beads` locally (e.g. ds-7ba.24 rotation, ds-xcr).
- **Branch protection:** `gh api …/branches/main` returns `"protected": false`, enforcement off. `/rulesets` and `/rules/branches/main` return `[]`. `/branches/main/protection` returned 404 (expected for a non-admin or an unprotected branch). **VERIFIED unprotected**: there are no required checks or reviews, and force-push and direct push are allowed for anyone with write access. Collaborators are UNKNOWN (403, needs push access).
- **Repo files:** LICENSE (MIT) present. **No** SECURITY.md (no vulnerability disclosure channel for a mainnet-funds project), CODEOWNERS, CONTRIBUTING, issue or PR templates. The repo is public.
- **Reviewer independence:** README.md:153-156 discloses that the external reviewer has joined as a co-founder. Further reviews "will come from outside the team". There is no professional audit yet.

---

## Diagram: infrastructure and deployment

```mermaid
flowchart LR
  subgraph Dev["Operator laptop (Matt)"]
    L1[git / gh<br/>self-merge PRs]
    L2[watch.sh<br/>ssh root@PILOT_HOST<br/>status/logs/kill/sync]
    L3[local .env<br/>scp to VPS]
    L4[vercel CLI deploy<br/>of dashboard/ - inferred]
    EB[(evidence-backup/<br/>manual sync)]
  end

  subgraph GH["GitHub (mattglory/deepstack, public)"]
    MAIN[main branch<br/>UNPROTECTED]
    CI[Actions: CI + Security<br/>npm ci, tests, audit, CodeQL<br/>tag-pinned, NOT a deploy gate]
    DB[Dependabot weekly]
    GIST[(Secret gist<br/>metrics.json)]
  end

  subgraph VPS["Single VPS (provider UNKNOWN) - hot wallet host"]
    PROV[provision.sh<br/>curl nodesource | bash<br/>ufw ssh-only, key-only ssh,<br/>root login w/ key allowed]
    INST[install.sh as root<br/>git pull main -> rsync<br/>npm install + tests as root<br/>no restart, no rollback]
    SVC[systemd deepstack-agent<br/>user deepstack, Restart=always<br/>--live --yes-mainnet --interval 1800]
    ENV[(.env 0600<br/>STACKS_PRIVATE_KEY, gist PAT,<br/>OpenRouter, HC URL, Hiro key)]
    ST[(journal/*.jsonl + state files<br/>dashboard/metrics.json<br/>KILL)]
    JD[journald]
  end

  subgraph EXT["Third-party services"]
    HIRO[Hiro API mainnet<br/>+ optional QuickNode fallback]
    BF[Bitflow ticker API]
    CG[CoinGecko oracle]
    OR[OpenRouter LLM tuner]
    HC[healthchecks.io<br/>30m period / 15m grace]
  end

  CHAIN[(Stacks mainnet<br/>Bitflow XYK + HODLMM<br/>wallet SP23PF...WK60)]
  VER[Vercel static dashboard<br/>*.vercel.app]
  USER[Public viewers]

  L1 --> MAIN --> CI
  DB --> MAIN
  MAIN -- "git pull (no pin/verify)" --> INST
  PROV --> INST --> SVC
  L3 -- scp --> ENV
  ENV --> SVC
  SVC --> ST
  SVC --> JD
  SVC -- reads/broadcasts --> HIRO --> CHAIN
  SVC --> BF
  SVC --> CG
  SVC --> OR
  SVC -- "ok / fail ping" --> HC
  HC -. "alert (integration UNKNOWN)" .-> Dev
  SVC -- "PATCH each cycle (gist PAT)" --> GIST
  L4 --> VER
  VER -- "fetch raw gist + same-origin" --> GIST
  USER --> VER
  VER -- "tx table via Hiro" --> HIRO
  L2 -- ssh root --> VPS
  ST -- "watch.sh sync (manual)" --> EB
```

---

## Prioritised recommendations (for the owner; not actioned)

1. **Key DR:** decide on and document custody of an offline backup for the post-rotation key (or a recovery path, e.g. owner-withdraw to a cold address) before running the mainnet rotation. Otherwise the loss of the VPS becomes the loss of the funds.
2. **Deploy hardening:**
   - Protect main (require CI and a review).
   - Deploy a pinned SHA or signed tag and check its CI status.
   - Switch to `npm ci --ignore-scripts` (or run the install as the `deepstack` user in a build directory).
   - Run tests outside `/opt/deepstack`.
   - Add an explicit restart step and a rollback (keep the previous release directory).
   - Create `journal/` in install.sh.
3. **Monitoring:**
   - Add an independent on-chain watcher for outgoing transfers from SP23PF…WK60 that the agent did not originate.
   - Alert on KILL, safety halts, XYK aborts and max-trades reached.
   - Confirm the healthchecks.io integrations.
4. **Dashboard and evidence:** add a `pilotEndedAt` (2026-09-27T20:59:43Z, as in .beads/review/final-2026-09-28/meta.json), or raise MAX_SAMPLES or archive, so the uptime tile and the PILOT_RESULTS reproducibility claim hold again. Automate journal backup off-host.
5. **Persist the XYK trade counter and the drawdown baseline** across restarts, or reword the unit, SAFETY_CONTROLS and README claims.
6. **Docs:**
   - Fix the README kill-switch and fail-streak wording.
   - Clear the stale PILOT_DEPLOY sections and the `journalctl -u deepstack` typo.
   - Update the VENUE_* HODLMM status, FLASH_REBALANCE status, IMPLEMENTATION_NOTES test counts, and the PILOT_RESULTS incident count.
   - Document the full env var set and add SECURITY.md.
