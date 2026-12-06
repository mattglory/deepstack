# Data, backup and disaster recovery

Baseline `690c5b0`, assessed 2026-11-03.

> A successful backup is not proof of recoverability. **This assessment found no evidence that anything has ever been restored.**

## 1. Data architecture

There is no database. All state is files on the VPS, plus the chain itself.

| Data | Where | Writer | Atomic write? | Classification | Loss impact |
|---|---|---|---|---|---|
| Agent key + API tokens | `/opt/deepstack/.env` (0600, by instruction; not enforced by code) | Operator, rotate/narrow CLIs | Yes (CLIs) | **Secret, critical** | No agent. **After rotation: loss of funds** unless backed up off-host |
| Rotation and backup files `.env.rotation`, `.env.pre-rotation`, `.env.phrase-backup` | VPS | CLIs | Yes | Secret | Transient |
| Decision journal `journal/YYYY-MM-DD.jsonl` | VPS | Agent, every tick | Append | Internal, evidentiary | The **only remaining full record of the pilot window** (see §4) |
| `journal/dlmm-pending-readd.json` | VPS | Agent | Yes | Operational, critical | Withdrawn capital awaiting re-add. Lost mid-recenter means manual reconstruction |
| `journal/dlmm-failstreak.json`, `flash-failstreak.json` | VPS | Agent | **No** | Safety state | Loss or corruption **re-arms** a stopped venue |
| `journal/capital-flows.json`, `wallet-migrations.json` | VPS | CLIs | Yes | Accounting | Owner withdrawals start to look like losses and can trip the drawdown halt; dashboard history breaks across the rotation |
| `journal/dlmm-deposit.json`, `experiment.json`, `key-rotation-progress.json` | VPS | Agent, CLIs | Mixed | Operational | Fee figure (re-seedable); experiment budget; mid-rotation resume |
| `dashboard/metrics.json` | VPS (+ gist mirror) | Agent, every tick; CLIs | **No** | Public telemetry, cost bases, `pilotStartedAt` | A torn write is **silently replaced with a fresh file** (`metrics.ts:147-153,276-286`): baseline, bases and vol history are lost |
| `KILL` | VPS | Operator | n/a | Control | Losing it resumes trading |
| Positions and balances | Stacks mainnet | Chain | n/a | Source of truth | Not lost with the host; recoverable with the key |

**Sensitive data handling:**
- No personal data is processed.
- The only secrets are keys and tokens.
- **Encryption in transit:** https to every SaaS (not enforced for operator-configured endpoints).
- **Encryption at rest:** UNKNOWN. It depends on the VPS provider's disk encryption; `.env` is plaintext.
- **Database access controls:** N/A.

## 2. Backups

| Item | Backup mechanism | Frequency | Off-site | Integrity checked | Restore tested |
|---|---|---|---|---|---|
| Agent key (current) | Presumably the original phrase or browser wallet (UNKNOWN) | n/a | UNKNOWN | No | No |
| Agent key (after rotation) | **None, by design** ("written to an owner-only file and nowhere else", `rotate-key-cli.ts:18`) | n/a | **No** | n/a | n/a |
| Journal + `metrics.json` | `deploy/watch.sh sync` to the laptop (`evidence-backup/`) | **Manual**; "weekly at least" in the docs | Laptop | No | No |
| `metrics.json` | Gist mirror (rolling, last 2000 samples) | Every cycle | GitHub | No | No |
| Other state files | **None** | n/a | No | n/a | n/a |
| Production `.env` structure / config | **None** (about 60 variables undocumented) | n/a | No | n/a | n/a |
| VPS snapshots | UNKNOWN (if enabled, they also keep old `.env` copies, which defeats the "shred") | UNKNOWN | UNKNOWN | No | No |
| Repository | GitHub (+ fork, + local clones) | Continuous | Yes | n/a | Implicitly |

## 3. RPO / RTO

None is defined. The effective values are:

| Scenario | Effective RPO | Effective RTO | Notes |
|---|---|---|---|
| Process crash | 0 | ~30 s (systemd) | Restart re-arms the XYK trade cap and the drawdown baseline (DSA-07) |
| Corrupt `metrics.json` | Everything (silent reset) | n/a | Nothing alerts |
| VPS loss, before rotation | Journal since the last manual sync; metrics ≤ 30 min (gist) | Undefined: provision + install + rebuild `.env` by hand from memory | Funds recoverable if the old phrase or browser wallet survives |
| VPS loss, **after rotation, as designed today** | n/a | **Never**: funds unrecoverable | **DSA-01, the most important DR gap** |
| GitHub account loss | Low | Hours (local clones) | Gist and dashboard data source lost |
| Provider outage (Hiro) | n/a | Until it recovers, unless a fallback is configured (UNKNOWN) | The hot-path read and broadcasts don't fail over anyway (DSA-08) |

## 4. Evidence integrity (a data-retention issue)

- `metrics.json` keeps only 2000 samples (≈ 41 days). The agent kept running after the pilot ended on 27 Sep, so **every pilot-window sample before 2026-09-21 has rolled off**.
- As a result, `docs/PILOT_RESULTS.md:241` ("`npm run m2:pnl` regenerates the headline numbers from `journal/*.jsonl` and `dashboard/metrics.json`") no longer holds for `metrics.json`.
- The live dashboard's uptime tile now computes about **63%**, because the window starts at `pilotStartedAt` with no end and the samples are truncated. The README and PILOT_RESULTS say **97.3%**.
- The pilot evidence now survives only in:
  - the VPS journal;
  - any laptop sync;
  - the reviewer's own snapshot (`.beads/review/final-2026-09-28/`, git-excluded, local).

## 5. Disaster recovery procedures

**None exist.** Minimum required:

1. **Key DR (before the rotation):**
   - Generate the new key so that a backup exists under documented custody, held by someone who is not the only VPS root. Options: an encrypted backup in two physically separate places, or a hardware-backed secret.
   - Alternatively, accept host loss = fund loss explicitly, **and** sweep profits and idle capital routinely to a cold owner address so that the hot wallet holds only working capital. *Recommended: do both.*
2. **State backup:** automated, encrypted, off-host, daily. Covers `journal/` (including all state files) and `metrics.json`. Retention ≥ 1 year for journals (grant and investor evidence).
3. **Config backup:** a sanitized `.env` manifest in the repo (names, purposes, defaults). The values go in the backup above.
4. **Rebuild runbook:** from zero on a fresh VM to observe mode, then to live. **Exercised once** on a scratch VM, timed, with the result recorded.
5. **Restore test:** restore journals and state onto the scratch VM; confirm that the agent resumes the same pending re-add and failstreak state and that the dashboard history continues.
6. **Targets** (proposal, needs owner approval): RPO 24 h for journals, 30 min for metrics; RTO 4 h to observe-only, 24 h to live trading. For the key: **RPO 0, recoverability mandatory**.
7. **Make `metrics.json` writes atomic and fail closed.** Add a `pilotEndedAt` (2026-09-27T20:59:43Z) so the pilot figures stop drifting.
