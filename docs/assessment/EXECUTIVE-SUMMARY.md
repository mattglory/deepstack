# Executive summary: DeepStack assessment, 2026-11-03

**Prepared for:** the Web3 security, DevOps and IT lead.

**Baseline:** `main` at `690c5b0`; live chain and dashboard state as of 2026-11-02/03.

**Scope and access:**
- Discovery and planning only. No code, infrastructure, keys or contracts were changed.
- Access was limited to the repository, public endpoints and the read-only GitHub API.
- There was **no access to the VPS, Vercel, healthchecks.io or the hosting provider**, so host-side controls are marked UNKNOWN.

**Independence:** this is an internal assessment. The author's organisation includes the former external reviewer.

## 1. What DeepStack is today

**Technically:**
- A single TypeScript process on a single VPS signs mainnet transactions every 30 minutes from one hot wallet. It manages owner-capital liquidity on Bitflow's sBTC/STX constant-product pool and HODLMM sBTC/USDCx concentrated pool, behind a fail-closed safety gate.
- The public dashboard is a static page fed by a GitHub gist.
- Vault v1 is retired on mainnet. Vault v2 (epoch-based, 2-of-3 multisig admin) exists only on testnet.

**Operationally:**
- One person (Matt) writes, merges, deploys, holds root and holds the key.
- There is no review requirement, no backup, no funds-movement monitoring and no incident procedure.

## 2. How far it has progressed

| Stage | Status |
|---|---|
| Owner-capital agent | **Running in production** since July 2026. 30-day public pilot completed and disclosed (60 txs, 44 succeeded, −1.08% vs HODL) |
| v2 vault | **Complete on testnet**, two new findings, not audited |
| Operability (DR, monitoring, governance, change control) | **Largely not started** |
| Outside deposits | **Not ready** |

## 3. What works, and what has been verified

**Verified in this assessment:**
- **Test suites:** 309/309 unit tests, `tsc` clean, 127/127 Clarinet, 0 `npm audit` vulnerabilities, CI green.
- **Agent liveness:** live, deployed commit `d83988b` (equals `main` for code), no telemetry gap over 65 minutes since 2026-09-21.
- **Dashboard:** live HTML is byte-identical to the repo.
- **Contract sources:** the v1 vault, v1 token, receiver and v2 testnet vault on-chain sources match the repo. The v2 testnet ledger equals its real STX balance.
- **Code-level controls:** fee and amount caps, nonce safety, oracle fail-closed, rotation tool safeguards, and no key logging. **No secrets in git history.**
- **Previously reported findings:** C1, H1–H3, M1–M2, L1–L5 and D1–D14 are fixed in v2 code.

## 4. What is incomplete

- Key rotation (tooled and rehearsed; not run).
- Key backup and recovery.
- Deploy hardening.
- Funds-movement and safety-event alerting.
- Backups and DR.
- Tests of the orchestration and broadcast paths.
- v2 fixes (W-01, W-02), v2 deploy tooling (W-03), v2 key ceremony.
- Outside audit.
- Legal position.
- Governance policies.
- Several public claims (uptime tile, kill-switch wording, AI claim).

## 5. Top 10 risks

| # | Risk | DSA | Sev. |
|---|---|---|---|
| 1 | The rotation as designed leaves the new key only on the VPS: **host loss = permanent fund loss** | 01 | High, time-critical (~5 Nov) |
| 2 | The agent key's 24-word phrase was exposed (VPS `.env`, browser wallet) and has not been rotated | 02 | High |
| 3 | Root deploy of unsigned, unprotected `main` with `npm install`. One account or package compromise gives the key | 03 | High |
| 4 | One person controls code, merge, deploy, host and key; no review; bus factor 1 | 04 | High |
| 5 | No funds-movement or safety-event alerting: a theft or a runaway would be silent | 06 | High |
| 6 | No backup, DR or restore test | 05 | High |
| 7 | v2: a recovery can be sandwiched to strip existing holders (probe: 100 → 83.33 STX) | 15 | Medium (High with outside deposits) |
| 8 | v2: the deployer can front-run `initialize`; the CLI defaults roles to the hot key | 16 | High if it happens |
| 9 | No independent assurance (reviewer now an insider; no audit, bounty or SECURITY.md) | 20 | High (gate) |
| 10 | Restart resets the drawdown baseline and the trade cap; hot-path RPC has no failover or timeout | 07, 08 | Medium |

## 6. Critical blockers

| Blocker | Unblocked by |
|---|---|
| Key DR decision before the rotation | A1 |
| The rotation itself | A2 |
| Branch protection and a review rule | A3 |
| An off-VPS funds-movement watcher | A4 |
| v2 W-01/W-03 fixes before any v2 mainnet deploy | C9, C10 |
| Outside auditor, key ceremony and legal opinion before any outside deposit | C14–C16 |

## 7. Before further development begins on money paths

1. Resolve key custody (A1), then rotate (A2).
2. Protect `main`, require a non-author review, add CODEOWNERS (A3).
3. Stand up the funds-movement watcher (A4). Give the second founder the ability to engage KILL (A5).
4. Record a change freeze: no v2 mainnet deploy, no cap or TVL increase, no new venues (A7).

## 8. Before production

Production here means **standing service for owner capital (P1)** and **outside deposits (P2)**.

- **P1:** gates G3–G5. That means the hardened deploy, a backup and restore drill, safety-event alerting, the host baseline, and fixes for DSA-07/08/09/10/11/13.
- **P2:** all of P1, plus:
  - W-01, W-02 and W-03 fixed;
  - a deploy runbook rehearsed from a fresh key;
  - the hardware-wallet 2-of-3 ceremony proven, with key 3 held outside the team;
  - an outside audit of a tagged commit;
  - a legal opinion;
  - a testnet dress rehearsal and a mainnet owner-capital round trip;
  - a two-person go-live record (G1–G8).

## 9. Resources required

| Resource | Why |
|---|---|
| A **professional Clarity auditor** | Book now for lead time |
| **Legal counsel** | Custodial vault |
| A **trusted third key custodian** outside the team | Multisig key 3 |
| **Two hardware wallets** | v2 signing |
| A **part-time second engineer** | Strongly recommended: bus factor and author ≠ reviewer; the test debt alone is several weeks of work |

Tooling is cheap: an off-host watcher, a backup target, gitleaks, a scratch VM, and optionally a fine-grained-token GitHub service account.

## 10. Your personal priorities

1. Stop the rotation from running before key DR is decided; then witness it.
2. Get `main` protected and start reviewing money-path PRs (and have yours reviewed).
3. Own monitoring: the watcher plus alerts to both founders.
4. Run the host baseline review with Matt. Own backup and DR and the restore drill.
5. Book the auditor and counsel now; scope the audit.
6. Draft the minimum governance pack (key policy, IR runbook, access register).
7. Keep the register, Beads and roadmap consistent. Close nothing without its evidence.

**Do not:** hold a multisig key while approving v2 changes, or sign off outside deposits alone.

## 11. Realistic sequence

| Week | Focus |
|---|---|
| **1** | A1 → A2, A3, A4, A5, A6, A7, A8; book the auditor and counsel |
| **2–3** | B1, B2, B3, B6, B7, B9; start B4 |
| **3–6** | C1–C8 (agent hardening) after B4/B5; C9 → C10 (v2); C13; C15 ceremony |
| **6+** | C14 audit (calendar-bound), C16 legal, D-items |
| **After the audit** | E1–E6 |

Outside deposits realistically take **weeks to months**, driven by audit and legal lead times, not by engineering.

## 12. What would prevent a safe launch today

For outside deposits, all of these, each independently sufficient:
- the exposed, unrotated key;
- no key recovery plan;
- the unprotected root deploy path;
- no funds-movement monitoring;
- no backup or DR;
- open v2 findings W-01 and W-03;
- unproven hardware-wallet signing and an undecided key 3;
- no outside audit;
- no legal position.

For the owner-capital agent, it keeps running at today's caps as a disclosed pilot. It is **not** a hardened standing service.

---

## CAN PROCEED (safe to start now)

These match `bd ready` for epic `ds-rmp`:

- A1 key custody decision; A3 branch protection and CODEOWNERS; A4 watcher; A5 second operator; A6 host baseline review; A7 change-freeze record.
- B2 env reference; B4 agent-cli test harness; B9 requirements and v2 strategy design.
- C4, C5, C6, C7, C8, C12, C13 (independent code hardening, each through a reviewed PR once A3 is in place).
- F1–F7 routines.
- Not Beads work items, but safe now: booking the auditor and counsel (lead time for C14/C16); drafting the key-ceremony plan (C15); the agent continuing to run at current caps, under the freeze.
- Next once a prerequisite closes:
  - A8 and B6 need A3;
  - B7 needs A5;
  - D4 and then E1 need A2.

## MUST FIX FIRST (blocks dependent work)

- **A1 → A2:** key DR, then rotation. Blocks C11 and D4, and G3/G4/G5.
- **A3:** branch protection. Blocks B1, B6 and A8, and any meaningful sign-off.
- **B4:** an importable agent-cli. Blocks C1, C2, B5 and then C3.
- **B9:** v2 strategy design. Blocks C9, C15 and C16.
- **C9 → C10:** v2 fixes and deploy tooling. Block C14 (the audit needs a frozen, fixed commit) and E3.

## MUST NOT GO TO PRODUCTION (outside deposits) UNTIL

1. G1: architecture, requirements and v2 strategy design signed off by both founders.
2. G2: the v2 strategy flow has been rehearsed end to end on testnet.
3. G3: no open High findings, and Mediums fixed or accepted by a named approver. Includes DSA-01/02/03/04/06/15/16/17.
4. G4: a pinned, unprivileged deploy; protected `main`; host baseline recorded; key rotated and verified on chain.
5. G5: a funds-movement watcher and safety alerts tested by drill; a backup restore drill passed; key recoverability demonstrated.
6. G6: fault-injection tests in CI, a rebuild drill, and a second-operator drill.
7. G7: an outside audit report on a tagged commit with findings closed; hardware-wallet 2-of-3 proven with key 3 outside the team; a legal opinion on file; SECURITY.md published.
8. G8: v2 mainnet bytes verified against the audited commit, an owner-capital gain/loss round trip done, and a two-person go-live record signed.
