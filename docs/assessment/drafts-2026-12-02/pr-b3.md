## Why

The agent's state exists only on the server: the decision journal and the files that make a restart safe. Those are a pending DLMM re-add, the failstreaks that keep a stopped venue stopped, the XYK trade count, the drawdown baseline, owner flows and holds, and the trend state. Today the only copy off the server is a manual `watch.sh sync` to a laptop, and nothing has ever been restored. Losing the server means rebuilding by hand, and a lost failstreak re-arms a venue that was deliberately stopped. (Assessment 2026-11, DSA-05; roadmap B3.)

## Change

- **`deploy/backup-state.sh`**, run daily:
  - Backs up everything in `journal/` plus `dashboard/metrics.json`, encrypted with age to each founder's public key, so either can restore alone.
  - Commits the result to a **private** repo and pushes with a deploy key that can write to that repo only.
  - Each completed journal day is added once. The state files, yesterday's and today's journal, and `metrics.json` go in a snapshot that is replaced every run, with a `MANIFEST.sha256` inside.
  - Retention is the repo's git history; with force-push blocked on the backup repo, a compromised server can't erase earlier backups.
  - It only reads the app dir. A failure exits non-zero and pings a separate healthcheck with `/fail`; the URL is never printed.
  - `--dry-run` lists what would be backed up.
- **`deploy/restore-state.sh`:**
  - Decrypts and verifies everything against the MANIFEST before writing anything.
  - Refuses while the agent runs, while KILL is off, or when `journal/` isn't empty.
  - Moves an existing `metrics.json` aside, and says when a pending DLMM re-add was restored.
- **`deploy/deepstack-backup.service` and `.timer`:**
  - Daily at 03:30 UTC plus up to 1 h random delay, `Persistent=true`, run as the agent user.
  - Hardened like the agent's unit, writable only in its `StateDirectory`.
  - Settings come from `/etc/deepstack/backup.env` (`deploy/deepstack-backup.env.example`), never the agent's `.env`.
- **`docs/STATE_BACKUP.md`:**
  - Install: repo, deploy key, pinned GitHub host key, age recipients.
  - Restore runbook: decrypt on a founder's machine, so the private key never goes on the server.
  - Post-restore checks, the drill with an RTO table, and the limits.

**Live behaviour change:** none for the agent. Nothing in `src/` that the agent runs is changed. The backup is a separate, opt-in unit that only reads the app dir.

## Install (operator, both founders)

1. Create the private backup repo, and protect `main` (block force pushes and deletion).
2. Generate the deploy key on the server, and add it to the repo with write access.
3. Pin GitHub's host key.
4. Install `age`. Each founder runs `age-keygen` on their own machine and sends only the public line.
5. Fill in `/etc/deepstack/backup.env`. Set up a separate healthchecks.io check (period 1 day, grace 3 h).
6. Run with `--dry-run`, then a first run, then enable the timer.
7. A founder test-restores into a scratch folder.

Full commands are in `docs/STATE_BACKUP.md`. The restore drill on a scratch VM (B3's acceptance) is a separate, attended step.

## Not changed

The agent, `install.sh` and `.env` handling. `.env*`, `KILL` and keys are never backed up: the key's recovery is the separate custody backup (A1).

## Tests

`src/state-backup.test.ts`:
- **Coverage:** every `*_PATH`/`*_DIR` default and every `journal/…` literal in `src/` must fall under what the backup includes. Checked: a probe file with `state/foo.json` makes it fail and names the file.
- **Selection (`--dry-run`):** days at least a full day old go one by one, the rest go in the snapshot, and `.env`, `KILL` and `.env.rotation.backup.asc` never appear.
- **Round trip:** backup into a local bare repo, run twice (no journal day re-added, 2 commits), restore into a fresh app dir. Every file is byte-identical, the old `metrics.json` is kept aside, and nothing secret is in the repo. Refusals tested: KILL missing, wrong identity (nothing written), non-empty `journal/`.
  - It uses the real `age` when installed. On my machine `age` isn't installed, so this ran with a stand-in `age` defined in the test (base64 behind a recipient check, **not** encryption), and the test name says so. **The real encryption is not covered by this run.** Install step 7 (a founder test-restore) covers it, as would a CI runner with `age`.

Typecheck clean; 549 pass / 0 fail. `bash -n` clean on both scripts. shellcheck isn't installed here.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
