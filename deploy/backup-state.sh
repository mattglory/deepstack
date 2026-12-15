#!/usr/bin/env bash
# Daily encrypted off-host backup of the agent's state (assessment 2026-11, DSA-05 / roadmap B3).
# docs/STATE_BACKUP.md has the install steps, the restore runbook and the drill.
#
# What it backs up: everything under $APP/journal (the decision journal and every state file:
# pending DLMM re-add, failstreaks, XYK trade count, drawdown baseline, capital flows, owner holds,
# wallet migrations, trend state, ...) and $APP/dashboard/metrics.json. NEVER .env*, KILL or keys:
# the key's recovery is the A1 custody backup, not this.
#
# How: it reads the app dir (never writes to it), encrypts with `age` to the recipients file (both
# founders' public keys, so either can restore alone), commits the ciphertext to a local clone of a
# PRIVATE repo, and pushes with a deploy key that can write to that repo only.
#   snapshot/state.tar.gz.age   replaced every run: journal/ minus completed days, plus metrics.json
#   journal/YYYY-MM-DD.jsonl.age  each completed day's journal, added once (they never change)
# Retention is the repo's git history: every daily snapshot stays reachable (`git log snapshot/`).
# With force-push blocked on the backup repo, a compromised server can add commits but not erase
# earlier backups.
#
# Config (EnvironmentFile, never the agent's .env): see deploy/deepstack-backup.env.example.
#   bash deploy/backup-state.sh            # what the timer runs
#   bash deploy/backup-state.sh --dry-run  # list what would be backed up; encrypts and pushes nothing

set -Eeuo pipefail
export LC_ALL=C
umask 077

APP="${DEEPSTACK_APP:-/opt/deepstack}"
REPO_DIR="${BACKUP_REPO_DIR:-/var/lib/deepstack-backup/repo}"
REMOTE="${BACKUP_REMOTE:-}"
BRANCH="${BACKUP_BRANCH:-main}"
RECIPIENTS="${BACKUP_RECIPIENTS:-/etc/deepstack/backup-recipients.txt}"
SSH_KEY="${BACKUP_SSH_KEY:-}"
KNOWN_HOSTS="${BACKUP_KNOWN_HOSTS:-}"
DRY=0; [ "${1:-}" = "--dry-run" ] && DRY=1

# What is backed up, relative to $APP. src/state-backup.test.ts checks that every state-file
# default in src/ falls under one of these, so a new state file can't be missed silently.
INCLUDE=(journal dashboard/metrics.json)

ping_hc() { # $1 = "" (success) or "/fail"; the URL is a capability, so it is never printed
  [ -n "${BACKUP_HEALTHCHECK_URL:-}" ] || return 0
  curl -fsS -m 10 --retry 3 -o /dev/null --data-raw "${2:-}" "${BACKUP_HEALTHCHECK_URL}$1" 2>/dev/null || echo "(healthcheck ping failed)" >&2
}
fail() { echo "backup FAILED: $*" >&2; ping_hc /fail "backup failed: $*"; exit 1; }
trap 'fail "line $LINENO: $BASH_COMMAND"' ERR

[ -d "$APP/journal" ] || fail "$APP/journal not found"
for i in "${INCLUDE[@]}"; do [ -L "$APP/$i" ] && fail "$APP/$i is a symlink; refusing"; done

TODAY=$(date -u +%F)
YESTERDAY=$(date -u -d "$TODAY -1 day" +%F)
# A day's journal is complete once it is at least a full day old: the agent appends only to
# today's file, and yesterday's stays in the snapshot so a write around midnight is never lost.
is_complete_day() { [[ "$1" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}\.jsonl$ ]] && [[ "${1%.jsonl}" < "$YESTERDAY" ]]; }

mapfile -t ALL_JOURNAL < <(cd "$APP/journal" && find . -maxdepth 1 -type f -printf '%f\n' | sort)
DAYS=(); SNAP=()
for f in "${ALL_JOURNAL[@]}"; do if is_complete_day "$f"; then DAYS+=("$f"); else SNAP+=("journal/$f"); fi; done
[ -f "$APP/dashboard/metrics.json" ] && SNAP+=("dashboard/metrics.json")
find "$APP/journal" -mindepth 1 -type d | grep -q . && echo "note: subdirectories under journal/ are not backed up" >&2

if [ "$DRY" = 1 ]; then
  echo "snapshot (${#SNAP[@]} files):"; printf '  %s\n' "${SNAP[@]}"
  echo "completed journal days (${#DAYS[@]}), each added once"; exit 0
fi

command -v age >/dev/null || fail "age not installed"
[ -s "$RECIPIENTS" ] || fail "recipients file $RECIPIENTS missing or empty"
[ -n "$REMOTE" ] || fail "BACKUP_REMOTE not set"
if [ -n "$SSH_KEY" ]; then
  [ -f "$SSH_KEY" ] || fail "deploy key $SSH_KEY not found"
  GIT_SSH_COMMAND="ssh -i $SSH_KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o BatchMode=yes"
  [ -n "$KNOWN_HOSTS" ] && GIT_SSH_COMMAND+=" -o UserKnownHostsFile=$KNOWN_HOSTS"
  export GIT_SSH_COMMAND
fi

if [ ! -d "$REPO_DIR/.git" ]; then
  mkdir -p "$(dirname "$REPO_DIR")"
  git clone -q "$REMOTE" "$REPO_DIR"
fi
cd "$REPO_DIR"
git config user.name "deepstack-backup"; git config user.email "deepstack-backup@localhost"
if git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null 2>&1; then
  git fetch -q origin "$BRANCH"; git checkout -q -f -B "$BRANCH" "origin/$BRANCH"
else
  git checkout -q --orphan "$BRANCH" 2>/dev/null || git checkout -q "$BRANCH"
fi

# Drop anything an interrupted run left behind (e.g. a half-written .age), so it is redone.
git clean -fdq
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/s/journal" "$TMP/s/dashboard" snapshot journal
# Copy first, then archive the copy: the agent writes its state files by rename, so each copied
# file is whole. Files are not copied at one instant, so two files can be a cycle apart.
for f in "${SNAP[@]}"; do cp -p "$APP/$f" "$TMP/s/$f"; done
(cd "$TMP/s" && find . -type f ! -name MANIFEST.sha256 -printf '%P\n' | sort | xargs -r sha256sum > MANIFEST.sha256)
tar -C "$TMP/s" --sort=name --owner=0 --group=0 --numeric-owner -czf "$TMP/state.tar.gz" .
age -R "$RECIPIENTS" -o snapshot/state.tar.gz.age "$TMP/state.tar.gz"

added=0
for f in "${DAYS[@]}"; do
  [ -f "journal/$f.age" ] && continue
  age -R "$RECIPIENTS" -o "journal/$f.age" "$APP/journal/$f"; added=$((added + 1))
done

git add -A snapshot journal
SUM=$(sha256sum snapshot/state.tar.gz.age | cut -c1-16)
if git diff --cached --quiet; then echo "no change since the last backup"
else git commit -q -m "state backup $(date -u +%FT%TZ): snapshot ${#SNAP[@]} files (age sha256 $SUM), +$added journal days"; fi
git push -q origin "HEAD:$BRANCH"
echo "backup ok: snapshot ${#SNAP[@]} files, +$added journal days, total $(find journal -name '*.age' | wc -l) days"
trap - ERR
ping_hc "" "snapshot ${#SNAP[@]} files, +$added days"
