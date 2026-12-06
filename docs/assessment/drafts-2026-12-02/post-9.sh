#!/usr/bin/env bash
# 2026-12-02: open the D1 (alerts) and B7 (governance) PRs. Skips any that already exist, so a second run is harmless.
set -uo pipefail
D=/home/unixx/Desktop/Workspace/Matt/deepstack/docs/assessment/drafts-2026-12-02
R=mattglory/deepstack
open_pr() { # branch title body
  local n; n=$(gh pr list -R "$R" --head "$1" --state all --json number -q '.[0].number')
  if [ -n "$n" ]; then echo "$1: PR already exists (#$n)"; else gh pr create -R "$R" --head "unixwhisperer:$1" --base main --title "$2" --body-file "$3"; fi
}
open_pr sec/d1-safety-alerts "Agent: safety-event alerts with reasons, and an alert drill (D1)" "$D/pr-d1.md"
open_pr sec/b7-governance "Docs: key management, vendors and continuity (governance pack, B7)" "$D/pr-b7.md"
