#!/usr/bin/env bash
# Reviews on #115 and #120 (2026-12-01). Run once; type only the "! bash ..." line, nothing after it.
set -euo pipefail
D=/home/unixx/Desktop/Workspace/Matt/deepstack/docs/assessment/drafts-2026-12-01
R=mattglory/deepstack
gh pr review 115 -R "$R" --approve --body-file "$D/r115.md"
gh pr review 120 -R "$R" --approve --body-file "$D/r120.md"
for p in 115 120; do gh api "repos/$R/pulls/$p/reviews" -q '.[] | "#'$p' \(.user.login) \(.state)"'; done
