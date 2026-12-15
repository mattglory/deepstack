# State backup and restore

The agent's state lives only on the server: the decision journal, and the small files that make it safe to restart (a pending DLMM re-add, the failstreaks that keep a stopped venue stopped, the XYK trade count, the drawdown baseline, owner flows and holds, trend state). Losing them means rebuilding by hand, and a lost failstreak **re-arms** a venue that was deliberately stopped.

`deploy/backup-state.sh` backs them up once a day, encrypted, to a private repo. `deploy/restore-state.sh` puts them back.

## What is backed up, and what isn't

| Backed up | Not backed up |
|---|---|
| Everything in `journal/`: every state file and every journal day | `.env*`: the wallet key and settings. The key's recovery is the separate custody backup, never this. |
| `dashboard/metrics.json`: the heartbeats (also published to the gist every cycle) | `KILL`: a restore always starts with KILL on anyway |
| | The code and `node_modules`: they are rebuilt from the repo by `deploy/install.sh` |

`src/state-backup.test.ts` fails if a new state file is added outside `journal/` and isn't added to the backup.

**Targets:** the backup runs daily, so up to 24 h of journal can be lost (RPO). The heartbeats are also on the gist every 30 minutes. The target for restoring to observe-only is 4 h (RTO); the drill below measures it.

## How it works

- Files are encrypted with [age](https://age-encryption.org) to **each founder's public key**, so either founder can restore alone. The server holds only public keys.
- The ciphertext is committed to a **private** GitHub repo and pushed with a **deploy key** that can write to that repo only.
- Repo layout:
  - `snapshot/state.tar.gz.age` is replaced every run. It holds the state files, today's and yesterday's journal, `metrics.json`, and a `MANIFEST.sha256` that the restore checks.
  - `journal/YYYY-MM-DD.jsonl.age` holds each completed journal day, added once. Days never change after they end, so they aren't re-uploaded.
- **Retention is the repo's git history:** every daily snapshot stays reachable (`git log -- snapshot/`). Size estimate: under ~1 MB a day.
- Turn on **branch protection with force-push and deletion blocked** on the backup repo. Then a compromised server can add commits but can't erase earlier backups.
- The script only reads the app dir. It copies the files first, then archives the copy. Each state file is written whole by the agent (write, then rename), but the files aren't copied at one instant, so two of them can be a cycle apart.

## Install (operator, as root on the server)

1. **Backup repo.** Create a **private** repo, for example `deepstack-state-backup`, and give both founders access. Under Settings, Branches, protect `main`: block force pushes and deletion.
2. **Deploy key.**
   ```
   install -d -m 0750 -o root -g deepstack /etc/deepstack
   ssh-keygen -t ed25519 -N '' -C deepstack-backup -f /etc/deepstack/backup_deploy_key
   chown deepstack:deepstack /etc/deepstack/backup_deploy_key && chmod 600 /etc/deepstack/backup_deploy_key
   cat /etc/deepstack/backup_deploy_key.pub   # repo Settings, Deploy keys, Add: tick "Allow write access"
   ```
3. **GitHub host key.** Pin it, and check it against GitHub's published fingerprints (docs.github.com, "GitHub's SSH key fingerprints"):
   ```
   ssh-keyscan -t ed25519 github.com > /etc/deepstack/github_known_hosts
   ssh-keygen -lf /etc/deepstack/github_known_hosts
   ```
4. **age and the recipients.**
   - Install age: `apt install age`.
   - Each founder runs `age-keygen -o deepstack-backup.key` **on their own machine** and keeps that file offline, for example in a password manager. Each sends only the `age1…` public line.
   - Put both lines in `/etc/deepstack/backup-recipients.txt`, owned root:deepstack, mode 0640.
5. **Settings.** Copy `deploy/deepstack-backup.env.example` to `/etc/deepstack/backup.env` (root:deepstack, 0640) and fill it in. For `BACKUP_HEALTHCHECK_URL`, use a **separate** healthchecks.io check with a period of 1 day and a 3 h grace, not the agent's own check.
6. **Check, then enable.**
   ```
   sudo -u deepstack env $(grep -v '^#' /etc/deepstack/backup.env | xargs) bash /opt/deepstack/deploy/backup-state.sh --dry-run
   cp /opt/deepstack/deploy/deepstack-backup.{service,timer} /etc/systemd/system/ && systemctl daemon-reload
   systemctl start deepstack-backup && journalctl -u deepstack-backup -n 20 --no-pager   # "backup ok: ..."
   systemctl enable --now deepstack-backup.timer
   ```
7. **Prove it decrypts.** One founder, on their own machine, clones the backup repo and runs the restore into a scratch folder (see "Restore", step 2). Do this once at install, and again after any change to the recipients.

## Restore

The identity (private key) should never go on the server. Decrypt on a founder's machine into a staging folder, then copy the result over.

1. **On the server:** install the code as usual (`deploy/install.sh`), then `touch /opt/deepstack/KILL` and `systemctl stop deepstack-agent`. Leave `journal/` empty.
2. **On the founder's machine:**
   ```
   git clone git@github.com:<owner>/deepstack-state-backup.git backup
   mkdir staging && touch staging/KILL
   bash deploy/restore-state.sh --identity ~/deepstack-backup.key --repo backup --app staging   # add --rev <commit> for an older day
   ```
   Everything is decrypted and checked against the snapshot's MANIFEST before anything is written. A wrong key, a tampered file, or a non-empty `journal/` stops it.
3. **Copy to the server:**
   ```
   rsync -a staging/journal/ root@<server>:/opt/deepstack/journal/
   rsync -a staging/dashboard/metrics.json root@<server>:/opt/deepstack/dashboard/metrics.json
   ssh root@<server> chown -R deepstack:deepstack /opt/deepstack/journal /opt/deepstack/dashboard/metrics.json
   ```

   Alternatively, run `restore-state.sh` on the server as root with `--app /opt/deepstack`. It refuses while the agent runs or KILL is off, and moves an existing `metrics.json` aside. The identity is then on the server for the duration, so delete it afterwards.

### After a restore (KILL still on)

- **`journal/dlmm-pending-readd.json`:** if present, capital was withdrawn and is waiting to be re-added. Check it against the chain before resuming.
- **`dlmm-failstreak.json` and `flash-failstreak.json`:** a venue that was stopped must still be stopped.
- **`owner-holds.json` and `capital-flows.json`:** must match what the owner set aside and withdrew. Otherwise the drawdown halt or the over-claim alerts fire.
- **`xyk-trades.json` and `drawdown-baseline.json`:** check the trade count and the baseline value.
- Then:
  1. Start the agent with KILL on.
  2. Watch a cycle or two.
  3. Remove KILL last.
  4. Record the restore in the deploy log.

## Drill (on a scratch VM, before relying on it)

The roadmap's acceptance is a restore on a scratch VM that **resumes the same pending re-add and failstreak state**, with the time measured. Use a scratch VM, a **testnet or empty** `.env`, and KILL on throughout: never the production key.

| Step | Started (UTC) | Done (UTC) |
|---|---|---|
| Provision the VM, `install.sh` | | |
| Clone the backup repo, restore to staging (founder machine) | | |
| Copy to the VM, chown | | |
| Agent started with KILL on; first cycle logs the restored state | | |
| **RTO to observe-only** (target 4 h) | | |

Check:
- the restored `dlmm-pending-readd.json` and failstreak files match the latest backup;
- the agent's first cycle reports them, without a fresh start;
- the dashboard history continues from the restored `metrics.json`.

Record the result, and which backup commit was used, in the deploy log.

## Limits

- **The backups are only as trustworthy as the server was when it made them.** age encrypts, but it doesn't sign: anyone with the recipients' public keys can encrypt. A compromised server could push forged backups from that point on. Earlier ones are safe in git history while force-pushes are blocked.
- **The deploy key is readable by the agent's user**, because the backup runs as that user. The repo holds only ciphertext, and with branch protection the key can add commits but can't erase them.
- Restoring an older day: use `--rev <commit>` (`git log --format='%h %ci %s' -- snapshot/`).
