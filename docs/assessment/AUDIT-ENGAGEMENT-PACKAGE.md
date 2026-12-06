# Independent Clarity audit: engagement package (roadmap C14 preparation)

**Status:** DRAFT, prepared 2026-11-03, for sending to candidate auditors once the founders approve. **Not yet sent.**

**Confidentiality:** share only under NDA, or after the fixes land. It describes open findings.

## 1. Request

| Item | Detail |
|---|---|
| Scope (core) | `contracts/deepstack-vault-v2.clar` (595 LOC at `690c5b0`; this will change with the C9 fixes) and `contracts/deepstack-vault-v2-token.clar` (68 LOC) |
| Scope (secondary, light review) | The off-chain deploy and admin tooling that sets the contract's roles: `src/m1/vault-v2-cli.ts`, `src/m1/vault-v2-multisig-cli.ts`. Also the strategy-side transaction construction |
| Out of scope | The v1 vault (retired, 0 TVL); the rebalance receiver (paused route); the trading agent (separate later review) |
| Frozen commit | **TBD**: the tag cut after C9 (v2 fixes W-01/W-02/initialize validation) and C10 (deploy tool) merge. The audit must target that tag, not a moving branch |
| Network | Stacks mainnet (Clarity 3, epoch 3.4), after the audit. Currently on testnet only |
| Expected TVL at launch | Capped by `max-tvl` (500 STX on testnet; launch value to be set by the founders) |
| Timeline wanted | Engagement booked now. The audit starts when the tag is cut |
| Deliverables wanted | Report with severities; re-review of fixes; a public summary permitted |

## 1a. Scope of work (2026-11-04: two lots; supersedes the "out of scope: trading agent" line above for Lot 2)

| Lot | Area | In scope | Deliverable |
|---|---|---|---|
| **1: smart contracts** | Vault v2 + share token | `deepstack-vault-v2.clar`, `-token.clar` at the frozen tag (after #59/#60); invariants §4; the Clarinet suite | Report with severities; fix re-review; publishable summary |
| 1 | Contract-adjacent tooling | `vault-v2-cli.ts`, `vault-v2-deploy.ts`, `vault-v2-multisig-cli.ts` (roles, network checks, post-conditions, signing) | Included in the Lot 1 report |
| **2: off-chain and operations** | Trading agent | `src/m1/agent-cli.ts` and its risk controls (drawdown halt, trade cap, oracle, post-conditions, KILL, watchdog), `src/m1/*-exec.ts` transaction builders | Report with severities |
| 2 | Deployment infrastructure | `deploy/install.sh`, `provision.sh`, `deepstack-agent.service`, CI workflows, branch protection | Included |
| 2 | Key management | `rotate-key-cli.ts`, `key-backup.ts`, KEY_CUSTODY.md, the custody ceremony, the multisig signing flow | Included |
| 2 | Operational security | Halt access, wallet watcher, host baseline (host-review output under NDA), backup/restore, incident response | Included; may be a review of evidence rather than live access |

**Out of scope for both:**
- the v1 vault (retired);
- the rebalance receiver (paused);
- third-party protocols (Bitflow, FlashStack). Their behaviour is a trust assumption the auditor should name.

**Conditions:**
- auditor independence (§6 Q5);
- a fixed commit per lot;
- no production access: Lot 2 works from the repo plus redacted evidence;
- findings are tracked in Beads; nothing is called "audited" until the report is final.

## 2. System summary for the auditor

- **What it is:** an epoch-based STX vault. Holders deposit STX for shares (dsSTX2, 9 decimals). The admin, a native 2-of-3 multisig, sweeps up to `max-deploy-bps` (50% now, hard ceiling 80%) to a **strategy wallet**. That wallet returns capital, which ends the epoch.
- **Settlement order:** P&L, then a performance fee over a per-share high-water mark (≤ 20%), then queued withdrawals at the post-fee price, then queued deposits.
- **Custodial by design:** the contract cannot verify what the strategy does with deployed capital (design note §1, non-goals).
- **Constants** (burn blocks):
  - `MAX-EPOCH` 432 (~3 days);
  - `TIMELOCK` 1008 (~7 days);
  - `WITHDRAWAL-DELAY` 288 (~2 days);
  - `MAX-FEE-BPS` 2000;
  - `MAX-DEPLOY-CEILING-BPS` 8000;
  - virtual offsets VA = 1 µSTX, VS = 1000 share units;
  - fixed point 1e18.
- **Roles:**
  - admin (multisig);
  - strategy (one address, timelocked change);
  - guardian (pause only; the agent hot key);
  - DEPLOYER (one-shot `initialize`);
  - anyone (`settle-overdue` after `MAX-EPOCH`, `confirm-*` after maturity).
- **Specification:** `docs/VAULT_V2_DESIGN.md`. Decisions D1–D14 are tagged `[review Dn]`. Section 10 holds the owner's decisions.

## 3. Remediation history (to show the auditor what was already found)

| Round | Date | Result |
|---|---|---|
| v1 internal-independent audit | 2026-10-07 | C1, H1–H3, M1–M2, L1–L5, I1. v1 paused and wound down |
| v2 design review | 2026-10-09, -11 | D1–D13 adopted |
| v2 code review | 2026-10-12 | D14 (write-off priced queued withdrawals) and V2-2 fixed (PR #16) |
| Testnet deployment | 2026-10-13 | Source byte-identical; ledger = balance on chain |
| 2026-11 assessment | 2026-11-03 | W-01 (recovery sandwich, Medium), W-02 (one-step strategy change, Low), W-03 (initialize front-run / deploy defaults, High if it happens), W-05–W-07 Info. Fixes in progress (C9/C10) |

**Independence note:** every review so far was done by a person who is now a co-founder. **This audit is the first fully independent review.**

## 4. Threat model and invariants (provided)

- Threat model, attack surface, role table: `WEB3-SECURITY-ASSESSMENT.md` §2–4.
- Invariants the team believes hold (please try to break them):
  1. **Solvency:** `total-assets + pending-deposits + ringfenced = vault-stx + capital-at-strategy`.
  2. **No admin path moves user funds or settled payouts**, other than the capped sweep to the strategy.
  3. **Exit is always possible** within `MAX-EPOCH` + `WITHDRAWAL-DELAY` (no withdrawal pause exists).
  4. **No value transfer between holders** from ordering of deposit, withdraw, settle or recover, except fees and strategy P&L. W-01 broke this. The C9 fuzz invariant is meant to enforce it.
  5. **Fee:** charged only on per-share gain above the high-water mark, rounded down.
  6. **Donations** cannot move the price per share (internal ledger; no balance reads).
- Known limitations to be disclosed: the custodial strategy, self-reported returns (D5/D11), stranded direct transfers (W-07), overflow only after an extreme drop in price per share (W-06).

## 5. Test suite (provided)

- Clarinet + Vitest: 127 tests at `690c5b0`. That will grow with C9.
- Adversarial FINDING/FIXED pairs; seeded invariant sequences.
- Exact-integer Python models of settlement (`v2model.py`, `v2model_d12_d13.py`), available on request.

## 6. Questions for candidate auditors

1. Clarity experience: prior Stacks audits, and public reports we can read.
2. Availability and duration for about 660 LOC plus the light tooling review. Fixed fee or day rate.
3. Re-review of fixes included?
4. Will they publish, or allow us to publish, the report?
5. Conflicts of interest with Bitflow, FlashStack, the Stacks Endowment, or the team.

## 7. Candidate sources

To be filled by the lead, with an independence check. Suggestions to consider:
- firms or individuals with published Clarity audits;
- reviewers known through the Stacks ecosystem who have **no** prior involvement with DeepStack.

The auditor must not be a team member or someone who has reviewed DeepStack before.
