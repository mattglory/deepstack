#!/usr/bin/env bash
# Restore the agent's state from the encrypted backup (deploy/backup-state.sh; docs/STATE_BACKUP.md).
#
#   bash deploy/restore-state.sh --identity <age identity file> --repo <local clone of the backup repo> \
#        [--rev <commit>] [--app /opt/deepstack]
#
# It restores journal/ (every state file and every journal day) and dashboard/metrics.json into
# the app dir, and refuses unless:
#   - the agent service is not running, and KILL is present in the app dir (so the restored state
#     is reviewed before the agent acts on it: a pending DLMM re-add, failstreaks, holds);
#   - the app's journal/ is empty or absent (it never mixes a restore with existing state).
# An existing dashboard/metrics.json (a fresh install ships an old copy) is moved aside, not deleted.
# Everything is decrypted and checked against the snapshot's MANIFEST before anything is written.
# Run as root for a real restore: the files are then given to the agent user (DEEPSTACK_USER).

set -Eeuo pipefail
export LC_ALL=C
umask 027

IDENTITY=""; REPO=""; REV="HEAD"; APP="${DEEPSTACK_APP:-/opt/deepstack}"
UNIT="${DEEPSTACK_SERVICE:-deepstack-agent}"; SVC_USER="${DEEPSTACK_USER:-deepstack}"
while [ $# -gt 0 ]; do
  case "$1" in
    --identity) IDENTITY="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --rev) REV="$2"; shift 2 ;;
    --app) APP="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
die() { echo "restore REFUSED: $*" >&2; exit 1; }
[ -f "$IDENTITY" ] || die "--identity <age identity file> is required"
[ -d "$REPO/.git" ] || die "--repo must be a local clone of the backup repo"
command -v age >/dev/null || die "age not installed"

# Preconditions on the target.
if command -v systemctl >/dev/null && systemctl is-active --quiet "$UNIT" 2>/dev/null; then
  die "$UNIT is running; stop it first (systemctl stop $UNIT)"
fi
[ -f "$APP/KILL" ] || die "KILL not present in $APP; touch $APP/KILL first, so the agent can't act on restored state before it is reviewed"
if [ -d "$APP/journal" ] && [ -n "$(ls -A "$APP/journal")" ]; then
  die "$APP/journal is not empty; move it aside first (this never merges a restore into existing state)"
fi
for d in "$APP/journal" "$APP/dashboard"; do [ -L "$d" ] && die "$d is a symlink"; done

COMMIT=$(git -C "$REPO" rev-parse --verify "$REV^{commit}") || die "no commit $REV in $REPO"
echo "restoring from backup commit $COMMIT ($(git -C "$REPO" log -1 --format='%ci  %s' "$COMMIT"))"

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/s" "$TMP/days"

# 1. Decrypt and verify everything into a temp dir.
git -C "$REPO" show "$COMMIT:snapshot/state.tar.gz.age" > "$TMP/state.tar.gz.age" || die "no snapshot in $COMMIT"
age -d -i "$IDENTITY" -o "$TMP/state.tar.gz" "$TMP/state.tar.gz.age" || die "snapshot does not decrypt with this identity (or was tampered with)"
tar -C "$TMP/s" -xzf "$TMP/state.tar.gz"
[ -f "$TMP/s/MANIFEST.sha256" ] || die "snapshot has no MANIFEST.sha256"
(cd "$TMP/s" && sha256sum --quiet -c MANIFEST.sha256) || die "snapshot contents do not match its MANIFEST"
listed=$(wc -l < "$TMP/s/MANIFEST.sha256"); present=$(cd "$TMP/s" && find . -type f ! -name MANIFEST.sha256 | wc -l)
[ "$listed" = "$present" ] || die "snapshot holds $present files but its MANIFEST lists $listed"

ndays=0
while IFS= read -r f; do
  [ -n "$f" ] || continue
  name=$(basename "$f" .age)
  [[ "$name" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}\.jsonl$ ]] || die "unexpected file in the backup: $f"
  [ -e "$TMP/s/journal/$name" ] && die "$name is both a completed day and in the snapshot"
  git -C "$REPO" show "$COMMIT:$f" > "$TMP/days/$name.age"
  age -d -i "$IDENTITY" -o "$TMP/days/$name" "$TMP/days/$name.age" || die "$f does not decrypt (or was tampered with)"
  rm "$TMP/days/$name.age"; ndays=$((ndays + 1))
done < <(git -C "$REPO" ls-tree -r --name-only "$COMMIT" -- journal/)

# 2. Write into the app dir.
mkdir -p "$APP/journal" "$APP/dashboard"
if [ -f "$TMP/s/dashboard/metrics.json" ] && [ -e "$APP/dashboard/metrics.json" ]; then
  aside="$APP/dashboard/metrics.json.pre-restore-$(date -u +%Y%m%dT%H%M%SZ)"
  mv "$APP/dashboard/metrics.json" "$aside"; echo "existing metrics.json moved to $aside"
fi
[ -d "$TMP/s/journal" ] && cp -pR "$TMP/s/journal/." "$APP/journal/"
[ -f "$TMP/s/dashboard/metrics.json" ] && cp -p "$TMP/s/dashboard/metrics.json" "$APP/dashboard/metrics.json"
[ "$ndays" -gt 0 ] && cp -pR "$TMP/days/." "$APP/journal/"
if [ "$(id -u)" = 0 ] && id "$SVC_USER" >/dev/null 2>&1; then
  chown -R "$SVC_USER:$SVC_USER" "$APP/journal"
  [ -f "$APP/dashboard/metrics.json" ] && chown "$SVC_USER:$SVC_USER" "$APP/dashboard/metrics.json"
fi

echo "restored: $((listed)) snapshot files and $ndays journal days into $APP"
echo "state files present:"; (cd "$APP/journal" && ls -1 ./*.json ./*.jsonl 2>/dev/null | grep -vE '^\./[0-9]{4}-[0-9]{2}-[0-9]{2}\.jsonl$' | sed 's|^\./|  journal/|' || true)
[ -f "$APP/journal/dlmm-pending-readd.json" ] && echo "NOTE: a pending DLMM re-add was restored; review it before removing KILL."
echo "KILL stays on. Review the state (docs/STATE_BACKUP.md, 'After a restore'), then start the agent; remove KILL last."
