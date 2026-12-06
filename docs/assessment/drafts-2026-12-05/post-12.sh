#!/usr/bin/env bash
# 2026-12-05: post the #127 correction comment (my review said "merged" where #59/#60 were closed unmerged).
# Skips if a comment with the marker already exists, so a second run is harmless.
# Run with:  ! bash docs/assessment/drafts-2026-12-05/post-12.sh
# Do NOT paste the output back into the chat.
set -uo pipefail
D=/home/unixx/Desktop/Workspace/Matt/deepstack/docs/assessment/drafts-2026-12-05
R=mattglory/deepstack
n=$(gh api "repos/$R/issues/127/comments" -q '[.[] | select(.user.login=="unixwhisperer" and (.body | contains("closed **unmerged**")))] | length')
if [ "$n" != "0" ]; then echo "#127 correction already posted"; else gh pr comment 127 -R "$R" --body-file "$D/r127-correction.md" && echo "#127 correction posted"; fi
