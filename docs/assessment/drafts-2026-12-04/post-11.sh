#!/usr/bin/env bash
# 2026-12-04: open the D2 (RPC budget + caps review) PR. Skips if it already exists, so a second run is harmless.
# Run with:  ! bash docs/assessment/drafts-2026-12-04/post-11.sh
# Do NOT paste the output back into the chat.
set -uo pipefail
D=/home/unixx/Desktop/Workspace/Matt/deepstack/docs/assessment/drafts-2026-12-04
R=mattglory/deepstack
existing=$(gh pr list -R "$R" --head sec/d2-rpc-budget --state all --json number -q '.[0].number')
if [ -n "$existing" ]; then echo "D2 PR already exists: #$existing"
else gh pr create -R "$R" --head unixwhisperer:sec/d2-rpc-budget --base main \
  --title "Agent: RPC budget monitoring, and the caps reviewed against the book (D2)" --body-file "$D/pr-d2.md"; fi
