#!/usr/bin/env bash
# 2026-12-01: approve #121; answer Matt's reviews on #50-#53 and #68. Run once; type only the "! bash ..." line.
set -euo pipefail
D=/home/unixx/Desktop/Workspace/Matt/deepstack/docs/assessment/drafts-2026-12-01
R=mattglory/deepstack
gh pr review 121 -R "$R" --approve --body-file "$D/r121.md"
for p in 50 51 52 53 68; do gh pr comment $p -R "$R" --body-file "$D/r$p.md"; done
gh api "repos/$R/pulls/121/reviews" -q '.[] | "#121 \(.user.login) \(.state)"'
