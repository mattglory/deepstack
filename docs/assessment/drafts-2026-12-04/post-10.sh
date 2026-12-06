#!/usr/bin/env bash
# 2026-12-04: approve Matt's #128 (wallet read check) and #127 (v3 design note section 11).
# Skips anything already approved, so a second run is harmless.
# Run with:  ! bash docs/assessment/drafts-2026-12-04/post-10.sh
# Do NOT paste the output back into the chat (a re-run once duplicated reviews).
set -uo pipefail
D=/home/unixx/Desktop/Workspace/Matt/deepstack/docs/assessment/drafts-2026-12-04
R=mattglory/deepstack
for p in 128 127; do
  n=$(gh api "repos/$R/pulls/$p/reviews" -q '[.[] | select(.user.login=="unixwhisperer" and .state=="APPROVED")] | length')
  if [ "$n" != "0" ]; then echo "#$p already approved"; else gh pr review $p -R "$R" --approve --body-file "$D/r$p.md" && echo "#$p approved"; fi
done
