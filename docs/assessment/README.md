# DeepStack assessment package (2026-11-03)

This package is a discovery and planning baseline for DeepStack at `main` `690c5b0`. **Nothing in the code, infrastructure, keys or contracts was changed to produce it.**

Start with [EXECUTIVE-SUMMARY.md](EXECUTIVE-SUMMARY.md).

| Document | Contents |
|---|---|
| [EXECUTIVE-SUMMARY.md](EXECUTIVE-SUMMARY.md) | The briefing: top risks, blockers, sequence, and the CAN PROCEED / MUST FIX FIRST / MUST NOT GO TO PRODUCTION lists |
| [PROJECT-STATUS.md](PROJECT-STATUS.md) | Purpose, stage, delivery history, and capability by proof level |
| [ARCHITECTURE-OVERVIEW.md](ARCHITECTURE-OVERVIEW.md) | System architecture diagram, agent cycle, module dependency map |
| [MODULE-INVENTORY.md](MODULE-INVENTORY.md) | Every module: status, tests, works, integrated, deployed, prod-ready |
| [WEB3-SECURITY-ASSESSMENT.md](WEB3-SECURITY-ASSESSMENT.md) | Contract inventory, threat model, trust-boundary diagram, privileges, findings, audit readiness, pre-mainnet checklist |
| [DEVOPS-INFRASTRUCTURE-ASSESSMENT.md](DEVOPS-INFRASTRUCTURE-ASSESSMENT.md) | Infrastructure inventory, deployment diagram, IaC, CI/CD, observability |
| [APPLICATION-SECURITY-ASSESSMENT.md](APPLICATION-SECURITY-ASSESSMENT.md) | Off-chain agent, CLIs, dashboard, supply chain |
| [GENERAL-IT-ASSESSMENT.md](GENERAL-IT-ASSESSMENT.md) | Asset inventory, IAM, host security, policies |
| [DATA-AND-DISASTER-RECOVERY.md](DATA-AND-DISASTER-RECOVERY.md) | State inventory, backups, RPO/RTO, DR plan |
| [TESTING-AND-QA-ASSESSMENT.md](TESTING-AND-QA-ASSESSMENT.md) | Test results, maturity, gaps, strategy per module |
| [PRODUCTION-READINESS.md](PRODUCTION-READINESS.md) | 15 domains, gates G1–G8 for two tracks, gate diagram |
| [RISK-REGISTER.md](RISK-REGISTER.md) | **Canonical findings DSA-01…33**, with evidence and acceptance criteria |
| [TECHNICAL-DEBT.md](TECHNICAL-DEBT.md) | TD-1…31 |
| [DEPENDENCIES-AND-BLOCKERS.md](DEPENDENCIES-AND-BLOCKERS.md) | Blockers, owed information, external dependencies, work dependency diagram |
| [TECHNICAL-ROADMAP.md](TECHNICAL-ROADMAP.md) | Work items A1…F7 with owners, effort, dependencies and acceptance criteria |
| [TECHNICAL-LEAD-RESPONSIBILITIES.md](TECHNICAL-LEAD-RESPONSIBILITIES.md) | RACI, separation of duties, external parties, the lead's priorities |
| [annex/](annex/) | Working notes from the four discovery streams (modules, contracts, ops, appsec) |

## Diagrams (Mermaid, editable)

1. **System architecture:** [ARCHITECTURE-OVERVIEW.md §2](ARCHITECTURE-OVERVIEW.md#2-system-architecture).
2. **Infrastructure and deployment:** [DEVOPS-INFRASTRUCTURE-ASSESSMENT.md §2](DEVOPS-INFRASTRUCTURE-ASSESSMENT.md#2-infrastructure-and-deployment-diagram).
3. **Web3 trust boundaries and attack surface:** [WEB3-SECURITY-ASSESSMENT.md §3](WEB3-SECURITY-ASSESSMENT.md#3-attack-surface-and-trust-boundaries).
4. **Production-readiness gates:** [PRODUCTION-READINESS.md §3](PRODUCTION-READINESS.md#3-gate-diagram).
5. **Dependency maps:**
   - modules: [ARCHITECTURE-OVERVIEW.md §5](ARCHITECTURE-OVERVIEW.md#5-module-dependency-map);
   - work items: [DEPENDENCIES-AND-BLOCKERS.md §4](DEPENDENCIES-AND-BLOCKERS.md#4-work-dependency-map).

## Tracking

The roadmap and Beads are kept consistent by ID:

| Beads | Contents | Matching document |
|---|---|---|
| Epic **`ds-asm`** | Findings. `ds-asm.N` = DSA-NN | [RISK-REGISTER.md](RISK-REGISTER.md) |
| Epic **`ds-rmp`** | Roadmap. Phase epics A–F; items titled `[A1]`…`[F7]` | [TECHNICAL-ROADMAP.md](TECHNICAL-ROADMAP.md) |
| Gates epic | `[G1]`…`[G8]` | [PRODUCTION-READINESS.md](PRODUCTION-READINESS.md) |

How the issues relate:
- A finding is blocked by the roadmap item(s) that remediate it.
- A gate is blocked by its roadmap items.
- The pre-existing `ds-xcr.15` (outside-deposit gate) is now blocked by G8.
- Pre-existing open issues (ds-7ba.19/.21/.23/.24/.25, ds-xcr.12/.15) are linked, not duplicated.

**Beads has no remote:** its state is local to one laptop and not shared (DSA-30, roadmap A8).

## Method and limits

- Four parallel read-only discovery streams. Their load-bearing claims were re-checked against the code before inclusion.
- Local test runs.
- On-chain reads via the public Hiro API.
- Four new simnet probes, kept in `.beads/review/assessment-2026-11-03/` (git-excluded).
- **UNKNOWN** marks anything that would need host, provider or account access.
- No legal opinion is given.
