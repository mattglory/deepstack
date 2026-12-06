# Remediation status: all 33 findings

Last updated 2026-11-04 (session 3).

**Rules:**
- The canonical definitions are in [RISK-REGISTER.md](RISK-REGISTER.md).
- A finding closes only when its acceptance criteria are met, with evidence in [VERIFICATION-LOG.md](VERIFICATION-LOG.md).
- Beads `ds-asm.N` = DSA-NN; remediation items are under `ds-rmp`.

**Status values:**
- **OPEN**: no work started.
- **PREPARED**: built and tested, awaiting someone's action.
- **IN REVIEW**: a branch awaits code review and approval.
- **BLOCKED**: depends on another item.
- **FIXED-UNVERIFIED**: merged, but not yet verified as deployed.
- **CLOSED**: acceptance criteria met.

At the end of this session **no finding is CLOSED**. That is expected: every acceptance criterion needs a merge, a deploy, a drill or a founder decision, and none has happened yet.

| DSA | Sev. | Finding (short) | Remediation | Status | Evidence | Blocker / next action |
|---|---|---|---|---|---|---|
| 01 | High | Rotated key only on VPS | A1 | **FIXED-UNVERIFIED** (code merged: #48 → `4941e19`, 2026-11-03) | merged tree = reviewed `ae48970`; gpg e2e | Custodian keys; voice-verified fingerprints; A1 approval in writing; testnet rehearsal (A1-CUSTODY-CEREMONY §6) |
| 02 | High | Exposed key not rotated | A2 | BLOCKED (A1) | Verifier baseline: not drained | A1, then Matt rotates; lead runs `verify-rotation.py` |
| 03 | High | Root deploy pipeline | B1 | **IN REVIEW** | #62; container test, 0 failures | Matt review; first VPS run with the agent stopped |
| 04 | High | One person controls everything | A3, A5 | **PREPARED** | CODEOWNERS `521aad9`; halt `135555d` | Matt: collaborator access, protection, halt install + drill |
| 05 | High | No backup / DR | B3, D3 | BLOCKED (B2) | n/a | B2 (env reference) first; then B3 restore drill needs VPS access |
| 06 | High | No funds-movement alerting | A4, D1 | **IN REVIEW** (A4) | `sec/a4-wallet-watcher`; 345/0; live dry runs | Webhook (L4); owner-address confirmation; testnet drill |
| 07 | Med | Restart resets drawdown baseline / trade cap | C1 | **IN REVIEW** | #64 (381/0) | Operator decision on the persistent baseline |
| 08 | Med | Failover / timeouts on the hot path | C2 | **IN REVIEW** | #65 (390/0) | Confirm the 45-min watchdog |
| 09 | Med | Post-conditions on the input leg only | C3 | **IN REVIEW** | #69 (459/0) | Merge after #65 and #67 |
| 10 | Med | DLMM token identity from RPC | C4 | **IN REVIEW** | `sec/c4-pin-dlmm-tokens` `757790c`; pins confirmed on chain | Matt review + approval |
| 11 | Med | Price trust | C5 | **IN REVIEW** | #67 (425/0) | Set `COINGECKO_API_KEY` before deploy |
| 12 | Low | AI can loosen risk | C6 | **IN REVIEW** | `sec/c6-ai-one-directional` `3d264b9` | Matt review |
| 13 | Low | State files fail open | C7 | **IN REVIEW** | `sec/c7-atomic-failclosed-state` `a90f506` | Matt review; pre-deploy breaker file check |
| 14 | Med | Orchestration untested | B4, B5 | **IN REVIEW** | #63 (13 tests), #66 (36 tests) | Merge |
| 15 | Med | v2 recovery sandwich | C9 | **IN REVIEW** | `sec/c9-v2-contract-fixes` `c81ea5a` (tests fail on the old contract), `f066cb5` (fix); see the log | Matt + outside review; redeploy verification later |
| 16 | High | v2 initialize front-run / CLI defaults | C9 (on-chain roles), C10 (tool) | **IN REVIEW** | `f066cb5` role checks; `sec/c10-v2-safe-deploy` `982c99c` (17 tests) | Matt review; testnet rehearsal from a fresh key |
| 17 | Low | v2 one-step strategy change | C9 | **IN REVIEW** | `accept-strategy-change` in `f066cb5` | As DSA-15 |
| 18 | Low | Old key keeps contract roles | C11 | BLOCKED (A2) | n/a | After rotation |
| 19 | High (gate) | Key ceremony unproven | C15 | OPEN | n/a | B9; custodian outside the team |
| 20 | High (gate) | No independent assurance | C13, C14, B6 | **IN REVIEW** (C13); prep (C14) | SECURITY.md `48fa9b2`; audit package drafted | Enable private reporting; contact auditors |
| 21 | Med | Public claims drift | D4, E1 | BLOCKED (A2) | n/a | After rotation (wallet set) |
| 22 | Med | Config not reproducible | B2, B8 | **IN REVIEW** (B2) | #68 (env reference + CI check) | Merge; B8 staging later |
| 23 | Low | Deploy defects | B1 | **IN REVIEW** | #62 | As DSA-03 |
| 24 | Low | CI hardening | B6 | **IN REVIEW** | #61; Secret scan green | Merge; make Secret scan a required check |
| 25 | Low | Endpoint tokens in logs, host regex, https | C8 | **IN REVIEW** | `sec/c8-kill-and-network-guards-v2` | Matt review; check `.env` endpoints are https |
| 26 | Low | Chain-id / network assertions | C8 (agent), C10 (v2 tool) | **IN REVIEW** | C8-v2; C10 `982c99c` | Matt review |
| 27 | Low | KILL semantics | C8 | **IN REVIEW** | C8-v2 (KILL before every broadcast) | Matt review |
| 28 | Med | Host hardening unverifiable | A6 | **PREPARED** | `deploy/host-review.sh` `712f6aa` | Supervised session with Matt |
| 29 | Low | Secret scope | C12 | OPEN | n/a | Ready to start |
| 30 | Low | Tracking local-only | A8 | **PREPARED** | `backup-tracking.sh` round-trip | Lead's key; storage location; shared tracker choice |
| 31 | Low | Debt and stale docs | E1, F6 | OPEN | n/a | n/a |
| 32 | Med | No IR / access / key / change policies | A5, A7, B7 | **PREPARED** (A7), partial (A5 access register) | `CHANGE_MANAGEMENT.md` `8740672`; `KEY_CUSTODY.md` | Founders approve; B7 after A5 |
| 33 | High (gate) | Legal position unknown | C16 | Prep | `LEGAL-BRIEFING.md` drafted | Matt's facts; choose counsel |

## Counts (updated, execution 2)

| Status | Count |
|---|---|
| CLOSED | 0 |
| IN REVIEW (PR open) | 20: DSA-03, 06, 07, 08, 09, 10, 11, 12, 13, 14, 15, 16, 17, 20 (C13), 22, 23, 24, 25, 26, 27 |
| PREPARED (awaiting a person) | 5: DSA-01, 04, 28, 30, 32 |
| BLOCKED | 4: DSA-02, 18, 21 (all after the rotation), 05 (B3 needs B2) |
| OPEN (incl. prep-only) | 4: DSA-19, 29, 31, 33 |
| **Total** | **33** |

**Session 3 (2026-11-04):**
- DSA-01 moves to FIXED-UNVERIFIED (1). PREPARED becomes 4: DSA-04, 28, 30, 32. Every other count is unchanged; none is CLOSED.
- New sub-findings from the independent re-review, inside existing DSAs, all with local fixes ready (unpushed):
  - DSA-04: R3-halt (Medium) `4e3d56b`;
  - DSA-03: R3-deploy symlink (Medium) `2bce7a8`;
  - DSA-06: R3-5 watcher no-channel (Medium) `3f11908`;
  - DSA-07: R3-1 silent re-baseline (Medium) `8df4335`;
  - DSA-08: R3-2 watchdog NaN (Low) `8df4335`.
- Open, needing a decision:
  - DSA-09: R3-6, DLMM add/withdraw still in Allow mode (Medium);
  - DSA-03: non-atomic activation (Medium).
- Details are in VERIFICATION-LOG.md "Session 3".

**Severity posture:**
- Unchanged on paper (10 High, 11 Medium, 12 Low), because nothing is deployed.
- **PRs are open** for 20 findings (#48–#69), and remediation is prepared for 5 more.
- **The High items with prepared fixes** (DSA-01, 04, 06) depend on founder actions, not engineering.

## Older open issues (not closed by this work)

| Issue | Status this session |
|---|---|
| ds-7ba.19 | Unchanged |
| ds-7ba.21 | Unchanged; C1 blocked on B4 |
| ds-7ba.23 | Unchanged; with B1 |
| ds-7ba.24 | Unchanged; A1 → A2 |
| ds-7ba.25 | Unchanged |
| ds-xcr.12 | Unchanged |
| ds-xcr.15 | Unchanged; blocked by G8 |
