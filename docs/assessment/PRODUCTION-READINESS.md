# Production readiness

Baseline `690c5b0`, assessed 2026-11-03.

## 0. Which "production"?

DeepStack is **already in production in one sense**: the agent has traded owner capital on mainnet since July 2026 and is live now. Readiness therefore has to be judged on two separate tracks:

| Track | Scope | Today |
|---|---|---|
| **P1: Owner-capital agent** | The autonomous agent on mainnet with the founders' own funds, at the current caps | **Running.** Acceptable as a disclosed pilot. **Not** hardened as a standing production service |
| **P2: Outside deposits** | v2 vault on mainnet, accepting third-party capital, with the agent or strategy deploying it | **Not ready. Blocked** on several gates |

No percentage completion is given: there is no requirements baseline to divide by. Status is per domain, with evidence.

## 1. Domain assessment

| # | Domain | Status P1 | Status P2 | Risk (P2) | Evidence | Outstanding work | Dependencies | Acceptance criteria |
|---|---|---|---|---|---|---|---|---|
| 1 | Architecture & system design | PARTIAL | PARTIAL | MEDIUM | [ARCHITECTURE-OVERVIEW.md](ARCHITECTURE-OVERVIEW.md); no prior architecture or requirements doc; single host, key and operator | Written requirements and non-functional targets; decide the hot-wallet working-capital model; v3 decision | none | Architecture and NFR doc approved by both founders |
| 2 | Application functionality | COMPLETE (pilot scope) | PARTIAL | MEDIUM | 309 tests; live telemetry; 44 successful pilot txs; v2 lifecycle on testnet | Strategy integration between the v2 vault and the agent is undefined (who runs the strategy key, how P&L is attributed) | 1 | End-to-end strategy flow documented and rehearsed on testnet |
| 3 | Smart contract security | n/a (v1 retired) | **BLOCKED** | **CRITICAL** | W-01 (DSA-15), W-03 (DSA-16) open; no professional audit | Fix W-01, W-02; deploy runbook; outside audit | 13, 14 | Audit report closed; fixes verified on redeployed bytes |
| 4 | Application security | PARTIAL | PARTIAL | HIGH | DSA-09–13, 25–27 | Post-conditions, token pinning, oracle hardening, fail-closed state | none | Each DSA item closed per its acceptance criteria |
| 5 | Infrastructure security | **PARTIAL (weak)** | **BLOCKED** | **CRITICAL** | DSA-02, 03, 28; root deploy pipeline; root SSH; key not rotated | Rotation (with DR), deploy hardening, host baseline | DSA-01 | Host baseline recorded; rotation verified on chain; deploy pinned and unprivileged |
| 6 | CI/CD & deployment | PARTIAL | **BLOCKED** | HIGH | CI good; branch unprotected; no deploy gate or rollback | Branch protection, review rule, pinned deploy, rollback | 11 | Protected `main`; a deploy that refuses non-green or unpinned commits; rollback rehearsed |
| 7 | Monitoring & observability | PARTIAL | **NOT STARTED** for funds | HIGH | Liveness only (DSA-06) | On-chain watcher, safety-event alerts, routing verified | none | Alert drill passed for each alert type |
| 8 | Database & data protection | PARTIAL | PARTIAL | MEDIUM | No DB; state files; non-atomic metrics (DSA-13) | Atomic writes, fail-closed breakers | none | Corrupt-file tests pass |
| 9 | Backup & disaster recovery | **NOT STARTED** | **NOT STARTED** | **CRITICAL** | DSA-01, DSA-05 | Key DR, state backup, rebuild runbook, restore drill | 12 | Restore drill recorded with measured RTO; key recoverability demonstrated |
| 10 | Performance & scalability | PARTIAL | UNKNOWN | MEDIUM | Not stressed. Quota incident 2026-09-15. Caps sized for a small book; `DLMM_MAX_TARGET_USD` default 250 shrinks larger positions | RPC call budget; review caps against TVL; capacity of the strategy at `max-tvl` 500 STX | 2 | RPC budget monitored; caps documented against TVL |
| 11 | Access control & governance | **NOT STARTED** | **BLOCKED** | **CRITICAL** | DSA-04, DSA-19, DSA-32 | Separation of duties, access register, key ceremony, multisig custody | none | Branch protection plus CODEOWNERS; signed custody records; access register |
| 12 | Documentation & operational procedures | PARTIAL | PARTIAL | MEDIUM | Rich docs, but stale or contradictory in places (DSA-21, DSA-31); no env reference | Env reference, v2 runbook, claims checklist, fix contradictions | 6 | Docs review passed; ds-7ba.25 and ds-xcr.12 closed |
| 13 | Incident response | **NOT STARTED** | **NOT STARTED** | HIGH | No runbook, no on-call; detection by log reading | IR runbook, contacts, severity levels, a tabletop exercise | 7 | Tabletop held; runbook approved |
| 14 | Compliance & third-party assurance | NOT STARTED | **BLOCKED** | **CRITICAL** | DSA-20, DSA-33 | Outside audit, legal opinion, SECURITY.md | 3 | Audit report; legal decision on file |
| 15 | Business continuity | **NOT STARTED** | **NOT STARTED** | HIGH | Bus factor 1; Beads local-only | Second operator able to KILL, rotate and withdraw; shared tracker | 11 | Second-operator drill passed |

## 2. Production gates

| Gate | Definition | P1 owner-capital agent | P2 outside deposits | What passes it |
|---|---|---|---|---|
| **G1** Architecture & requirements validated | Written architecture, requirements and NFRs; trust model agreed | **Passable now** (this package plus founder sign-off) | Blocked on the strategy integration design | Founders sign off ARCHITECTURE, the threat model and the NFR targets (RTO/RPO, caps) |
| **G2** Core functionality complete | Features complete, tested and running in the target environment | **PASSED** (pilot scope) | Partial: v2 complete on testnet; strategy flow undefined | v2 strategy flow rehearsed end to end on testnet |
| **G3** Security findings addressed | No open High or above; Mediums fixed or accepted by a named approver | **BLOCKED**: DSA-01/02/03/04/06 | **BLOCKED**: plus DSA-15/16/17 | Each finding closed per its acceptance criteria |
| **G4** Infrastructure & deployment hardened | Pinned unprivileged deploy, protected branch, host baseline, rotated key | **BLOCKED** | **BLOCKED** | DSA-03/04/23/24/28 closed |
| **G5** Monitoring, backups & recovery validated | Funds-movement alerting; restore drill; key DR demonstrated | **BLOCKED** | **BLOCKED** | DSA-01/05/06 closed with drill records |
| **G6** Performance & operational testing | Fault-injection tests; rebuild drill; second-operator drill | **NOT STARTED** | **NOT STARTED** | DSA-08/14 closed; drills recorded |
| **G7** Independent review & approvals | Outside review or audit of a tagged commit; legal opinion; security sign-off by someone not the author | Not required for P1, though an outside light review is recommended | **BLOCKED**: no outside reviewer engaged | Audit report; legal decision; sign-off record |
| **G8** Production authorization | Named approvers sign a go-live record with the gate evidence attached | n/a (already running; re-authorize after G3–G5) | **NOT STARTED**: no approvers defined | A two-person go-live record |

## 3. Gate diagram

```mermaid
flowchart LR
  G1["G1 Architecture and requirements<br/>P1: passable now<br/>P2: needs strategy design"]
  G2["G2 Core functionality<br/>P1: PASSED<br/>P2: partial"]
  G3["G3 Security findings<br/>BLOCKED<br/>DSA-01 02 03 04 06<br/>(P2 also 15 16 17)"]
  G4["G4 Infra and deploy hardened<br/>BLOCKED<br/>DSA-03 04 23 24 28"]
  G5["G5 Monitoring, backup, recovery<br/>BLOCKED<br/>DSA-01 05 06"]
  G6["G6 Ops and failure testing<br/>NOT STARTED<br/>DSA-08 14"]
  G7["G7 Independent review and approvals<br/>P2 BLOCKED<br/>DSA-19 20 33"]
  G8["G8 Production authorization<br/>P2 NOT STARTED"]
  G1 --> G2 --> G3
  G3 --> G4 --> G5 --> G6 --> G7 --> G8
  G3 -. "parallel" .-> G5
  classDef pass fill:#d4edda,stroke:#2e7d32,color:#000
  classDef block fill:#f8d7da,stroke:#c62828,color:#000
  classDef partial fill:#fff3cd,stroke:#f9a825,color:#000
  class G2 pass
  class G1 partial
  class G3,G4,G5,G7 block
  class G6,G8 partial
```

## 4. Bottom line

- **P1 (agent, owner capital).**
  - Acceptable to **keep running at current caps** as a disclosed pilot.
  - **Not acceptable as a standing production service** until G3–G5 are cleared for DSA-01/02/03/04/06.
  - The key rotation is the most urgent single action, and it must not run until DSA-01 is resolved.
- **P2 (outside deposits).** **Not ready.** The earliest safe point needs, at a minimum:
  1. P1's gates cleared;
  2. W-01 and W-02 fixed;
  3. a pinned and rehearsed deploy (W-03);
  4. the key ceremony proven;
  5. an outside audit;
  6. a legal opinion.

  Most of these are sequential.
