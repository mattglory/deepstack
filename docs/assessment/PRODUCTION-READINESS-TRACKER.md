# Production-readiness tracker: G1–G8

Last updated 2026-11-04 (session 3: reassessed; no gate passes; no evidence from the target environment yet).

**Scope of this file:**
- Gate definitions are unchanged from [PRODUCTION-READINESS.md](PRODUCTION-READINESS.md) §2. This file only tracks each criterion against evidence.
- Beads: `ds-rmp.7.1`–`.7.8`.
- **Tracks:**
  - P1 = owner-capital agent (G3–G5 required to call it hardened);
  - P2 = outside deposits (all of G1–G8, no exceptions).

**Summary:** no gate has passed. The owner-capital pilot continues at its disclosed limits under the change freeze (A7, pending approval).

| Gate | P1 | P2 | Criteria met / total |
|---|---|---|---|
| G1 Architecture and requirements | Not passed (needs sign-off) | Not passed | 0 / 2 |
| G2 Core functionality | Passed (pilot scope, at assessment) | Not passed | P2: 0 / 2 |
| G3 Security findings addressed | **Blocked** | **Blocked** | 0 / 13 closed; 10 in review (A2, C11, D4 wait on the rotation) |
| G4 Infra and deploy hardened | **Blocked** | **Blocked** | 0 / 5 |
| G5 Monitoring, backups, recovery | **Blocked** | **Blocked** | 0 / 6 |
| G6 Ops and failure testing | Not started | Not started | 0 / 7 |
| G7 Independent review and approvals | n/a | **Blocked** | 0 / 4 |
| G8 Production authorization | n/a | Not started | 0 / 4 |

## Criteria

### G1: architecture and requirements validated (needs B9)
- [ ] Founders sign off ARCHITECTURE-OVERVIEW, the threat model and the NFR targets (RTO/RPO, caps).
- [ ] v2 strategy-integration design (who holds the strategy key, P&L attribution, caps vs TVL). *Needed for P2.*

### G2: core functionality complete
- [x] P1: pilot scope running. Evidence: the assessment (309 tests; live telemetry; 44 successful pilot txs).
- [ ] P2: v2 strategy flow rehearsed end to end on testnet (E3).
- [ ] P2: B9 design signed off.

### G3: security findings addressed (13 items)

| Item | State | Evidence |
|---|---|---|
| A2 rotation | Blocked (A1) | Verifier ready; baseline recorded |
| A3 protection | In review | #49; payload for Matt |
| A5 independent halt | In review | #50; local tests |
| C1 persist risk state | In review | #64 |
| C3 post-conditions | In review | #69 |
| C4 pin DLMM tokens | In review | #56 |
| C5 oracle hardening | In review | #67 |
| C6 AI one-directional | In review | #57 |
| C7 fail-closed state | In review | #55 |
| C8 KILL and network guards | In review | #58 |
| C9 v2 fixes (P2) | In review | #59 |
| C11 retire old key roles | Blocked (A2) | n/a |
| D4 public evidence fixes | Blocked (A2) | n/a |

The criterion "no open High; Mediums fixed or accepted by a named approver" is **not met**: 10 High findings are open.

### G4: infrastructure and deployment hardened
- [ ] A2 key rotated and verified on chain.
- [ ] A3 `main` protected (API output recorded).
- [ ] A6 host baseline recorded.
- [ ] B1 pinned, unprivileged deploy; rollback rehearsed. *(#62; rehearsed in a container, not yet on the VPS.)*
- [ ] B6 CI hardened. *(#61, green including Secret scan.)*

### G5: monitoring, backups and recovery validated
- [ ] A1 key recoverability demonstrated (custodian derivation witnessed, testnet rehearsal).
- [ ] A4 watcher running off the VPS; alert delivered to both founders; testnet drill.
- [ ] B3 restore drill on a scratch VM, with RTO measured.
- [ ] C7 fail-closed state deployed.
- [ ] D1 safety-event alerts drilled.
- [ ] D3 off-host log retention.

### G6: performance and operational testing
- [ ] B4, B5 orchestration and fault-injection tests in CI. *(#63, #66.)*
- [ ] B8 staging instance.
- [ ] C2 hung-RPC watchdog test. *(#65.)*
- [ ] D2 RPC budget monitoring.
- [ ] E3 testnet dress rehearsal.
- [ ] E4 IR tabletop and second-operator drill.

### G7: independent review and approvals (P2)
- [ ] C13 SECURITY.md merged and private reporting enabled. *(#54.)*
- [ ] C14 outside audit report on a tagged commit; findings dispositioned. *(Package + shortlist + outreach email drafted; not sent.)*
- [ ] C15 hardware-wallet 2-of-3 proven on testnet; key 3 held **outside the team**; custody record signed.
- [ ] C16 written legal opinion. *(Briefing drafted.)*

### G8: production authorization (P2)
- [ ] E1 claims checklist.
- [ ] E2 v2 mainnet docs.
- [ ] E5 mainnet deploy of the audited commit; source verified; owner-capital gain/loss round trip.
- [ ] E6 two named go-live approvals (OPS + SEC), with an outside attestation attached.

## Session 3 reassessment (2026-11-04)

A gate passes only on evidence of the control **operating in its intended environment**. Code or docs alone never pass a gate.

| Area | Code | Merged | Deployed | Operated / drilled | Independently verified | Gate status |
|---|---|---|---|---|---|---|
| Code integration | 22 PRs green; full stack 522/0 with fixes | 1 of 22 (#48) | — | — | AI re-review only (not independent assurance) | Not passed |
| Key custody (A1) | yes | **yes** (#48) | n/a | no custodian keys yet | no | Not passed |
| Rotation (A2) | tool yes | yes | — | not run (gated on A1 §6) | — | Not passed |
| Emergency halt (A5) | yes + fix | no | no | no drill | no | Not passed |
| Deployment (B1) | yes + fix | no | no | container only | no | Not passed |
| Monitoring (A4) | yes + fix | no | no | local endpoint only; **no real Slack delivery** | no | Not passed |
| Backup / recovery (B3) | **no tooling** | — | — | no restore | no | Not passed |
| Trading safety (C1–C8) | yes (+ follow-up) | no | no | tests only | partly (AI reviewer) | Not passed |
| Vault rehearsal (C9/C10/E3) | yes | no | old version on testnet | new version not rehearsed | no | Not passed |
| Independent audit (C14) | package + SoW | — | — | not contacted | — | Not passed |
| Operational ownership | register drafted | — | — | owners not confirmed (A1 §1) | — | Not passed |

**Production decision: NOT READY.**

## Separation-of-duties checks applied to the gates

| Rule | Status |
|---|---|
| No gate is signed off by the author of its evidence alone | Policy written (`CHANGE_MANAGEMENT.md` §3.7) |
| Every security-sensitive change this session awaits Matt's review | Applied |
| The lead does not hold multisig key 3 | Applied (decision L8) |
| G7 needs an outside auditor; G8 needs two named approvers plus an outside attestation | Recorded |
