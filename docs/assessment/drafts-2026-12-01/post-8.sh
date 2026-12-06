#!/usr/bin/env bash
# 2026-12-01: open the E1 docs/claims PR. Skips if it already exists, so a second run is harmless.
set -uo pipefail
D=/home/unixx/Desktop/Workspace/Matt/deepstack/docs/assessment/drafts-2026-12-01
R=mattglory/deepstack
existing=$(gh pr list -R "$R" --head sec/e1-docs-claims --state all --json number -q '.[0].number')
if [ -n "$existing" ]; then echo "E1 PR already exists: #$existing"
else gh pr create -R "$R" --head unixwhisperer:sec/e1-docs-claims --base main \
  --title "Docs: claims match the code and chain, and a claims checklist (DSA-21, DSA-31 / E1)" --body-file "$D/pr-e1.md"; fi
