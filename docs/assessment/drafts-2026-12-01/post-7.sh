#!/usr/bin/env bash
# 2026-12-01: open the D4 PR; approve Dependabot #114, #72, #73. Skips anything already done, so a second run is harmless.
set -uo pipefail
D=/home/unixx/Desktop/Workspace/Matt/deepstack/docs/assessment/drafts-2026-12-01
R=mattglory/deepstack
existing=$(gh pr list -R "$R" --head sec/d4-public-evidence --state all --json number -q '.[0].number')
if [ -n "$existing" ]; then echo "D4 PR already exists: #$existing"
else gh pr create -R "$R" --head unixwhisperer:sec/d4-public-evidence --base main \
  --title "Dashboard: pilot archive, fixed wallet set, tampered telemetry rejected, CSP (DSA-21 / D4)" --body-file "$D/pr-d4.md"; fi
for p in 114 72 73; do
  n=$(gh api "repos/$R/pulls/$p/reviews" -q '[.[] | select(.user.login=="unixwhisperer" and .state=="APPROVED")] | length')
  if [ "$n" != "0" ]; then echo "#$p already approved"; else gh pr review $p -R "$R" --approve --body-file "$D/r-deps.md" && echo "#$p approved"; fi
done
