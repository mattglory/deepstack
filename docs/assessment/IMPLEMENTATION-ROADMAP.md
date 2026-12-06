# Implementation roadmap: execution view

This file shows **how the work is actually being executed**:
- the order;
- who or what is doing each item;
- what runs in parallel;
- what is waiting on whom.

The plan itself, with every item's acceptance criteria, stays in [TECHNICAL-ROADMAP.md](TECHNICAL-ROADMAP.md). IDs and Beads items are unchanged. Last updated 2026-11-03.

## Workstreams

| WS | Items | Owner | State | Branches |
|---|---|---|---|---|
| **WS-1 Keys** | A1 → A2 → C11 | SEC designs and verifies; OPS executes | #48 A1; awaiting agreement, custodian keys and a testnet rehearsal | `sec/a1-key-backup-gate` |
| **WS-2 Governance and access** | A3, A5, A6, A7, A8 → B6, B7 | SEC prepares; OPS applies | PRs #49 A3, #50 A5, #51 A6, #52 A7, #54 C13, #61 B6; A8 tooling ready | `sec/a3-codeowners`, `sec/a5-independent-halt`, `sec/a6-host-review`, `sec/a7-change-management` |
| **WS-3 Monitoring** | A4 → D1, D3 | SEC | #53 A4; delivery test pending (webhook) | `sec/a4-wallet-watcher` |
| **WS-4 Agent hardening** | C4, C6, C7, C8 now; B4 → C1, C2; B4 → B5 → C3; C5 | ENG (agent), SEC reviews, OPS approves before deploy | PRs #55–#58 (C7, C4, C6, C8), #63 B4, #64 C1, #65 C2, #66 B5, #67 C5, #69 C3: all in review | `sec/c4-…`, `sec/c6-…`, `sec/c7-…`, `sec/c8-…-v2` |
| **WS-5 v2 contract** | C9 → C10 → (C14) → E3 → E5 | ENG, SEC + EXT review | #59 C9, #60 C10 in review | `sec/c9-v2-contract-fixes` → `sec/c10-v2-safe-deploy` |
| **WS-6 External assurance** | C14, C15, C16 | SEC coordinates; OPS budget | Packages + outreach emails drafted (OUTREACH-DRAFTS.md); not sent | n/a |
| **WS-7 Deploy and DR** | B1, B2, B3, B8 | SEC + ENG | #62 B1 and #68 B2 in review (container-tested); B3 and B8 need VPS access | n/a |

## Sequence (dependency order)

```mermaid
gantt
  dateFormat  YYYY-MM-DD
  title Execution sequence (planned; dates are targets, not commitments)
  section Keys
  A1 design+tool (done, review)        :done, a1, 2026-11-03, 1d
  A1 agree + custodian keys + rehearsal :a1b, after a1, 3d
  A2 rotation (Matt) + verify (lead)   :a2, after a1b, 1d
  C11 retire old key roles             :c11, after a2, 2d
  section Governance
  A3 PR + protection (Matt)            :a3, 2026-11-03, 3d
  A5 install + drill                   :a5, 2026-11-04, 3d
  A6 host review session               :a6, 2026-11-04, 2d
  A7 policy approval                   :a7, 2026-11-03, 3d
  B6 CI hardening                      :b6, after a3, 2d
  B7 governance pack                   :b7, after a5, 5d
  section Monitoring
  A4 built (done, review)              :done, a4, 2026-11-03, 1d
  A4 delivery + testnet drill          :a4b, after a4, 3d
  D1 safety-event alerts               :d1, after a4b, 3d
  section Agent hardening
  C4 C6 C7 C8 PRs                      :c48, 2026-11-03, 4d
  B4 agent-cli importable              :b4, 2026-11-05, 5d
  C1 C2 after B4                       :c12, after b4, 4d
  B5 then C3                           :b5, after b4, 6d
  section v2
  C9 contract fixes                    :c9, 2026-11-03, 4d
  C10 safe deploy tool                 :c10, after c9, 4d
  C14 audit (calendar)                 :c14, after c10, 21d
  section Deploy and DR
  B1 hardened deploy                   :b1, after a6, 5d
  B2 env reference                     :b2, 2026-11-05, 2d
  B3 backup + restore drill            :b3, after b2, 4d
```

**Effort** (engineer-days, as in the technical roadmap):

| Group | Estimate | Status |
|---|---|---|
| Phase A | ~8–10 | Mostly prepared; now mostly waiting on people |
| B1–B9 | ~25–35 | n/a |
| C1–C13 | ~20–30 | n/a |
| C14–C16 | Calendar-bound, weeks | n/a |
| D | ~5 | n/a |
| E | ~10–15 plus rehearsals | n/a |

## What is waiting on whom

| Waiting on | Items |
|---|---|
| **Matt** | A1 agreement and merge; A2 rotation; A3 (collaborator access + protection); A5 install and drill; A6 session; A7 approval; reviews of every PR; owner-address confirmation for the watcher; a testnet wallet for drills |
| **The lead** | Custodian GPG key (L2); halt SSH key (L3); webhook (L4); opening the PRs (L5); auditor and counsel choice (L6, L7) |
| **External** | Auditor (C14); counsel (C16); third key custodian (C15); FlashStack admin (C11) |
| **Nothing (engineering can proceed)** | C12 (secret scope), D2, D4 (after rotation), E1 docs; everything else engineering-side is in review |

## Rules that hold throughout

- No change to the live agent is deployed without a reviewed, approved PR (see `docs/CHANGE_MANAGEMENT.md` in PR `sec/a7-change-management`).
- No rotation before A1 is accepted.
- No v2 mainnet deploy.
- No outside deposits before G1–G8.
- `docs/assessment/` stays out of the public repo.
