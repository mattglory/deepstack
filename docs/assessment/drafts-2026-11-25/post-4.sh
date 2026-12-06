#!/usr/bin/env bash
# Replies on #111, #104, #101, #112, #113. #112/#113 are APPROVE reviews (Matt needs these to merge). Run once.
set -euo pipefail
D=/home/unixx/Desktop/Workspace/Matt/deepstack/docs/assessment/drafts-2026-11-25
R=mattglory/deepstack
gh pr review 112 -R "$R" --approve --body-file "$D/r112.md"
gh pr review 113 -R "$R" --approve --body-file "$D/r113.md"
gh pr review 104 -R "$R" --comment --body-file "$D/r104c.md"
gh pr comment 101 -R "$R" --body-file "$D/r101b.md"
gh pr comment 111 -R "$R" --body-file "$D/r111.md"
for p in 104 112 113; do gh api "repos/$R/pulls/$p/reviews" -q '.[] | "#'$p' \(.user.login) \(.state)"'; done
