# Technical roadmap

This roadmap is built from the [risk register](RISK-REGISTER.md) and the [production gates](PRODUCTION-READINESS.md). Every work item exists in Beads under epic **`ds-rmp`**, with one child epic per phase and the same IDs in the title.

**Field legend:**
- **Effort** is in engineer-days for one engineer familiar with the code: S ≤ 1, M 2–5, L 5–15. "Cal." marks calendar time driven by an outside party.
- **Blocking** names the gates the item blocks.
- **Roles:**
  - OPS: founder / operator.
  - SEC: security & DevOps lead.
  - ENG: engineer.
  - EXT: outside reviewer or auditor.
  - LEGAL: counsel.
  - CUST: key custodians.

## Phase A — Immediate blockers (this week; before the key rotation and before further work on money paths)

| ID | Work item | Pri | Role | Effort | Depends on | Acceptance criteria | Verification | Module | Blocking |
|---|---|---|---|---|---|---|---|---|---|
| A1 | **Key custody and DR decision for the rotation**: off-host encrypted backup of the new key (≥ 2 locations, named custodian) and/or a hot-wallet working-capital cap with sweeps to a cold address | P0 | OPS decides, SEC reviews, CUST | S | none | Custody note written; the new address can be derived from the backup offline **before** funds move | SEC witnesses the derivation | `rotate-key-cli` | A2, G5 |
| A2 | **Run the mainnet key rotation** (rehearsed 2026-10-30), confirm that the owner-withdraw, multisig and strategy addresses are not from the old phrase, retire the browser-wallet import | P0 | OPS executes, SEC verifies | S | A1 | Old wallet at dust, exact amounts at the new address, migration recorded, dashboard continuous | On-chain txids checked; ds-7ba.24 closed | wallet, rotation | G3, G4 |
| A3 | **Protect `main`**: required CI, 1 non-author review, CODEOWNERS for money paths, `deploy/` and `.github/`; enable secret scanning and push protection | P0 | OPS (admin), SEC | S | none | Branch protection API shows the rules; CODEOWNERS merged | `gh api …/protection` | repo | B1, G3, G4 |
| A4 | **Funds-movement watcher off the VPS**: alert on any outgoing transfer or call not in the agent journal, and on a balance drop > X%; two recipients | P0 | SEC | M | none | Drill: a test transfer from a testnet copy alerts both founders within 10 min | Drill record | new (external) | G5 |
| A5 | **Second operator path**: SEC can engage KILL without OPS (named account, no shared root); write the access register | P0 | OPS, SEC | S | none | SEC engages and clears KILL in a drill | Drill record | deploy/ops | G3 |
| A6 | **Host baseline review** (read-only session with OPS): sshd, ufw, authorized keys, patches, `.env` perms, snapshots, provider MFA | P1 | SEC with OPS | S | none | Checklist recorded; gaps filed | Recorded checklist | VPS | B1, G4 |
| A7 | **Change freeze decision record**: no v2 mainnet deploy, no cap or TVL increase, no new venues until G3–G5 pass for P1 | P0 | OPS, SEC | S | none | Signed decision note | Note in repo or Beads | governance | none (control) |
| A8 | **Shared tracker**: give Beads a remote, or mirror the register to GitHub issues, so both founders see one backlog | P1 | SEC, OPS | S | A3 | Both founders can see and edit the backlog | Inspect | Beads | none |

## Phase B — Foundation

| ID | Work item | Pri | Role | Effort | Depends on | Acceptance criteria | Verification | Module | Blocking |
|---|---|---|---|---|---|---|---|---|---|
| B1 | **Hardened deploy pipeline**: pinned CI-green SHA or signed tag; unprivileged build outside `/opt/deepstack`; `npm ci --ignore-scripts` (or `dist/` + `--omit=dev`); no tests on the host; keep the previous release; explicit restart; create `journal/` | P0 | SEC designs, ENG builds | M | A3, A6 | `install.sh` refuses an unpinned or non-green ref; rollback rehearsed; fresh-VM install works | Scratch-VM run | `deploy/` | G4 |
| B2 | **Environment reference + production config manifest** (names, defaults, secret flag; values in the backup) | P1 | ENG, SEC | S | none | Every `process.env` read is documented; CI check that fails on undocumented vars | CI | `.env.example`, docs | B3, B8 |
| B3 | **State backup + rebuild runbook + restore drill**: daily encrypted off-host backup of `journal/` and `metrics.json`; timed rebuild from zero | P0 | SEC | M | B2 | A restore drill on a scratch VM resumes the pending re-add and failstreak state; RTO measured | Drill record | ops | G5 |
| B4 | **Make `agent-cli` importable** and add a mocked-RPC integration harness per decision branch (including safety halt → 0 broadcasts) | P1 | ENG | M | none | Tests in CI | CI | `agent-cli.ts` | C1, C2, G6 |
| B5 | **DLMM recenter fault-injection harness**: failure at each step, plus restart mid-sequence | P1 | ENG | M | B4 | Pending state and resume asserted for every step | CI | `dlmm-recenter-exec.ts` | C3, G6 |
| B6 | **CI hardening**: actions pinned by SHA, `permissions: contents: read`, gitleaks, `clarinet check` | P1 | SEC | S | A3 | Workflows merged and green | CI | `.github/` | G4 |
| B7 | **Minimum governance pack**: key-management policy, IR runbook, change-management rule, vendor list, continuity plan | P1 | SEC drafts, OPS approves | M | A5 | Approved; tabletop scheduled | Review | governance | E4, G8 |
| B8 | **Staging / observe instance** on a separate host and key (testnet or mainnet observe-only) | P2 | SEC | M | B1, B2 | Deploys there first; a soak period is defined | Inspect | ops | G6 |
| B9 | **Requirements, NFRs and v2 strategy-integration design** (who holds the strategy key, how P&L is attributed, caps versus TVL) | P1 | OPS, SEC | M | none | Founders sign off | Review | design | G1, C9, E3 |

## Phase C — Security remediation

| ID | Work item | Pri | Role | Effort | Depends on | Acceptance criteria | Verification | Module | Blocking |
|---|---|---|---|---|---|---|---|---|---|
| C1 | Persist the XYK trade count and the drawdown baseline (or an absolute floor) | P1 | ENG | S | B4 | Restart test: budget 60−N, baseline kept | CI | `agent-cli.ts` | G3 |
| C2 | Route the hot-path read, broadcasts and OpenRouter through `withRpc` / `AbortSignal.timeout`; add a cycle watchdog | P1 | ENG | M | B4 | Hung-RPC test bounded; broadcast fails over | CI | `stacks.ts`, `actions.ts`, `dlmm-execute.ts`, `ai/tune.ts` | G6 |
| C3 | "Sends ≤ 0" post-conditions for every non-input asset on all autonomous calls; derived withdraw min-outs | P1 | ENG, SEC reviews | M | B5 | Transaction snapshot tests | CI + 1 mainnet tx inspected | `actions.ts`, `dlmm-*` | G3 |
| C4 | Pin DLMM token identities and decimals per pool; skip the cycle on mismatch | P1 | ENG | S | none | Mismatch test causes a skip + alert | CI | `dlmm-read.ts`, `dlmm-recenter-exec.ts` | G3 |
| C5 | Oracle hardening: staleness check, a second source with fail-closed on disagreement, min-outs floored by the reference, reference check before DLMM open and withdraw | P1 | ENG, SEC reviews | M | none | Stale, disagreement and deflated-quote tests produce no broadcast | CI | `safety.ts`, `quotes.ts`, `dlmm-*` | G3 |
| C6 | AI layer one-directional (slippage `min`, band `max`), `isFinite`, timeout; correct the README claim | P2 | ENG | S | none | Tests | CI | `ai/tune.ts` | G3 |
| C7 | Atomic writes everywhere; unreadable breaker = tripped + alert; never overwrite a corrupt `metrics.json` | P1 | ENG | S | none | Corrupt-file tests | CI | state modules | G5 |
| C8 | Hardening bundle: URL redaction, exact Hiro host match, https only, mainnet assert in the DLMM and flash gates, absolute KILL path re-checked per broadcast, KILL required in all broadcasting CLIs | P2 | ENG | S | none | Tests | CI | `rpc.ts`, `agent.ts`, CLIs | G3 |
| C9 | **v2 contract fixes**: W-01 (recover gated on paused/write-off; timelocked unpause after a write-off), W-02 (strategy acceptance), value-transfer fuzz invariant, overflow test | P0 (for P2) | ENG; SEC + EXT review | M | B9 | Probes P1 and P3 flipped and passing; invariant in CI | CI | `deepstack-vault-v2.clar` | G3 (P2), C14 |
| C10 | **v2 deploy tooling + runbook**: clean commit pin, sha256 record, chain-id assert, required explicit principals, refuse admin = deployer, back-to-back deploy/link/init, post-deploy source diff; Deny-mode `vault-v2-cli` | P0 (for P2) | ENG, SEC | M | C9 | Testnet rehearsal from a fresh key; CLI tests refuse the defaults | Testnet txids | `vault-v2-cli.ts` | E3, E5 |
| C11 | Retire the old key's contract roles: v1 admin hand-off (or a public dead-mark) and FlashStack de-approval of the receiver | P2 | OPS | S | A2 | On-chain state | Hiro read | v1, receiver | G3 |
| C12 | Secret scope: fine-grained gist token on a dedicated account; treat the healthcheck URL as secret; check the devnet mnemonics are unfunded on mainnet | P2 | SEC | S | none | Token replaced; check recorded | Inspect | `publish.ts` | none |
| C13 | SECURITY.md + disclosure policy + contact | P1 | SEC | S | none | Merged | Inspect | repo | G7 |
| C14 | **Engage an outside auditor** for v2 + token (+ light review of the signing and deploy path) on a tagged commit | P0 (for P2) | OPS budget, SEC coordinates, EXT | L, cal. | C9, C10 | Audit report; findings closed or accepted by a named approver | Report | contracts | G7 |
| C15 | **Key ceremony**: hardware-wallet 2-of-3 proven on testnet with the real devices; key-3 custodian outside the team; strategy key custody; Deny-mode strategy txs | P0 (for P2) | OPS, SEC, CUST | M | B9 | Testnet txids from hardware devices; signed custody record | Txids | multisig | G7, E5 |
| C16 | **Legal opinion** on operating a custodial third-party vault | P0 (for P2) | OPS, LEGAL | cal. | B9 | Written opinion or decision | Document | n/a | G7 |

## Phase D — Reliability

| ID | Work item | Pri | Role | Effort | Depends on | Acceptance criteria | Verification | Module | Blocking |
|---|---|---|---|---|---|---|---|---|---|
| D1 | Safety-event alerts: halt, KILL, XYK abort, trade cap, low fee reserve, disk, journal write failure; verify healthchecks.io routing | P1 | ENG, SEC | S | A4 | Each alert fired once in a drill | Drill | `agent-cli.ts`, `journal.ts` | G5 |
| D2 | RPC budget monitoring; review caps (`DLMM_MAX_TARGET_USD`, per-swap caps) against the book size | P2 | ENG | S | B2 | Budget dashboard or alert; caps documented | Inspect | rpc, config | G6 |
| D3 | Off-host log retention (journald forwarding or a periodic export) | P2 | SEC | S | B3 | 90-day searchable logs | Inspect | ops | G5 |
| D4 | Public-evidence fixes: `pilotEndedAt`, archive the pilot metrics in the repo, hardcode the wallet set in the dashboard, clamp `updated`, add a CSP | P1 | ENG | S | A2 | Dashboard uptime = PILOT_RESULTS value; tampered-gist test | Live check | dashboard, metrics | G3 |

## Phase E — Production preparation

| ID | Work item | Pri | Role | Effort | Depends on | Acceptance criteria | Verification | Module | Blocking |
|---|---|---|---|---|---|---|---|---|---|
| E1 | Docs cleanup + claims checklist: each public claim linked to code or a txid; closes ds-7ba.25 and ds-7ba.19's doc part | P1 | OPS, SEC reviews | M | D4 | Checklist complete; issues closed | Review | docs | G8 |
| E2 | v2 mainnet docs: disclosure, runbook, audit doc; mark v1 docs as v1 (ds-xcr.12) | P1 (for P2) | ENG, SEC | M | C10, C14 | Docs merged | Review | docs | G8 |
| E3 | Full testnet dress rehearsal: v2 + strategy + agent + hardware signing, including a gain and a loss epoch | P0 (for P2) | OPS, SEC | M | C10, C15, B9 | Txids recorded; books balance | Hiro | all | G6, G8 |
| E4 | IR tabletop (key compromise, oracle halt, contract incident) + second-operator drill | P1 | SEC | S | B7, A5 | Exercise record | Record | governance | G6 |
| E5 | Mainnet v2 deploy of the audited, tagged commit; on-chain source diff; owner-capital gain/loss round trip before any outside deposit | P0 (for P2) | OPS executes, SEC verifies | M | E3, C14, C16 | On-chain state and source verified; round trip recorded | Hiro | contracts | G8 |
| E6 | Go-live record: two-person sign-off with gate evidence attached | P0 (for P2) | OPS + SEC (+ EXT attestation) | S | All above | Signed record | Inspect | governance | G8 |

## Phase F — Post-production (continuous)

| ID | Work item | Cadence | Role |
|---|---|---|---|
| F1 | Review Dependabot, `npm audit` and CodeQL output; triage alerts | Weekly | SEC |
| F2 | Access review (GitHub, VPS, SaaS, signers) | Monthly | SEC + OPS |
| F3 | Token rotation (gist, API keys); hot-key rotation trigger policy | Quarterly, or on any suspicion | SEC |
| F4 | DR restore drill; IR tabletop | Quarterly | SEC |
| F5 | Re-audit on any contract change; bug bounty after the first audit | Per change | OPS + EXT |
| F6 | Technical-debt burn-down ([TECHNICAL-DEBT.md](TECHNICAL-DEBT.md), DSA-31) | Each sprint | ENG |
| F7 | Claims audit of README and dashboard against chain data | Monthly | SEC |

## Sequencing and parallelism

**Must happen in order:**
- A1 → A2 → C11.
- A3 → B1 → B8.
- B4 → (C1, C2) and B4 → B5 → C3.
- B9 → C9 → C10 → E3 → E5 → E6.
- C9 + C10 → C14 (the audit needs the frozen, fixed commit) → E2/E5.
- C15 → E3.
- C16 → E5.

**Can run in parallel now:**
- A3, A4, A5, A6, A7 and A8 (people and process; no code conflicts).
- B2, B6, B7 and B9.
- C4, C5, C6, C7, C8, C12 and C13 (independent code areas).
- Booking the auditor and counsel (C14 and C16 lead times) can start immediately, even though their work needs C9/C10.

The critical path to outside deposits is roughly: B9 → C9 → C10 → C14 (audit, calendar-bound) → E3 → E5 → E6, with C15 and C16 running alongside. **This is weeks to months, dominated by audit and legal lead times, not engineering.**

The dependency graph is drawn in [DEPENDENCIES-AND-BLOCKERS.md](DEPENDENCIES-AND-BLOCKERS.md).
