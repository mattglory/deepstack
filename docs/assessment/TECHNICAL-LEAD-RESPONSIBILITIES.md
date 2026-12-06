# Responsibilities of the Web3 security, DevOps and IT lead

**Context:**
- The team is two founders.
- Matt (founder/operator) wrote nearly all of the code, merges it, deploys it, holds root on the host and the hot key, and signs.
- Hillary did the October 2026 external review and has since joined as co-founder. She now leads Web3 security, DevOps and general IT.

That change creates the central governance problem this document addresses:

- **The person who was the independent check is now on the team.** The project's own commitment (`VAULT_V2_DESIGN.md:310`, README) is that further reviews and the audit come from outside.
- **The lead should own controls, not personally perform or approve every one of them.**

## 1. Guiding rules

1. **Own the control, not the action.** The lead designs a control, verifies it works, and keeps the evidence. The action itself (deploy, sign, rotate) is done by someone else wherever possible.
2. **Two people for anything that moves money or changes what runs in production.** The author does not approve. The signer of one key does not hold a second.
3. **Independence is bought from outside.** Security sign-off for outside deposits needs a reviewer who neither wrote the code nor works for the company.
4. **Evidence over attestation.** A control counts only when there is a txid, a drill record, an API output or a document.

## 2. Responsibility matrix

**R** = does the work · **A** = accountable (approves) · **C** = consulted · **I** = informed · **EXT** = outside party.

### Web3 security

| Responsibility | SEC lead (Hillary) | OPS/founder (Matt) | ENG | EXT | Notes |
|---|---|---|---|---|---|
| Security architecture and threat model | **A/R** | C | C | C | This package is v1 of the threat model; keep it current |
| Smart-contract review (internal) | **R** | C | R (author) | n/a | Internal review is necessary but **not sufficient** |
| Independent review / audit | **A** (scope, coordinate) | A (budget) | C | **R** | Must be outside the team (DSA-20) |
| Vulnerability tracking (register, Beads) | **A/R** | R (fixes) | R | I | Shared tracker needed (A8) |
| Key-management oversight (policy, ceremony, custody records) | **A/R** (policy, verification) | R (operational keys) | n/a | CUST | The lead should **not** hold a v2 multisig key *and* approve v2 changes; key 3 should be outside the team |
| Security sign-off for releases touching money paths | **A** for P1 | R | R | **A** for P2 | For outside deposits, sign-off = lead **plus** outside auditor attestation |
| Incident response, Web3 (key compromise, contract issue) | **A/R** (runbook, coordination) | R (on-chain actions) | C | C | Pre-agree who can pause what |

### DevOps

| Responsibility | SEC lead | OPS | ENG | EXT | Notes |
|---|---|---|---|---|---|
| Infrastructure architecture | **A/R** | C | C | n/a | n/a |
| CI/CD governance (branch protection, required checks, CODEOWNERS) | **A/R** | R (GitHub admin action) | I | n/a | A3, B6 |
| Infrastructure as code / reproducibility | **A** | C | **R** | n/a | B1, B2, B8 |
| Deployment security (pinned, unprivileged deploy) | **A** (design, review) | **R** (runs deploys) | R (builds the tooling) | n/a | The lead should not be the only deployer *and* the reviewer of the same deploy |
| Monitoring and alerting | **A/R** | I | R | n/a | A4, D1; alerts go to both founders |
| Backup and recovery | **A/R** | R (holds values) | n/a | n/a | B3; drills owned by the lead |
| Reliability / capacity | **A** | C | **R** | n/a | C2, D2 |

### General IT and security

| Responsibility | SEC lead | OPS | Others | Notes |
|---|---|---|---|---|
| IT asset inventory | **A/R** | C | n/a | [GENERAL-IT-ASSESSMENT.md](GENERAL-IT-ASSESSMENT.md) §1 is the starting point |
| Identity and access management (access register, MFA, reviews, offboarding) | **A/R** | R (grants on accounts he owns) | n/a | Monthly review (F2) |
| Security policies (infosec, key management, acceptable use) | **A/R** (draft) | **A** (co-approve) | n/a | B7 |
| Incident response (overall) | **A/R** | R | n/a | Tabletop E4 |
| Vendor risk | **A/R** | C | n/a | Vendor list in B7 |
| Compliance coordination | **R** (coordinate) | **A** | **LEGAL** | C16; a business decision, not a technical one |
| Business continuity | **A/R** (plan) | R | n/a | Second-operator capability (A5) |
| Technical documentation ownership | **A** | R (content for his systems) | ENG | Claims checklist (E1) |

## 3. Separation of duties to establish

| Duty | Today | Target |
|---|---|---|
| Write code on a money path / approve it | Same person | Author ≠ approver (A3) |
| Approve a deploy / run the deploy | Same person, no approval step | Deploy only CI-green, reviewed commits; deployer ≠ reviewer |
| Hold the hot key / monitor the hot wallet | Same person, no monitoring | Watcher run by the lead, off the VPS (A4) |
| v2 multisig signers | Key 3 undecided; the testnet keys sat on one machine | 3 different people or devices; key 3 outside the operating team (C15) |
| v2 deployer / v2 admin | CLI defaults admin = deployer | Fresh deployer key; admin = multisig; the deployer key is destroyed after `initialize` (C10) |
| Security sign-off for outside deposits | The former reviewer, now an insider | Outside auditor + the lead + the founder (G7/G8) |
| Grant evidence / claims | Self-reported | Claims checklist reviewed by the lead (E1) |

## 4. Where additional people or parties are needed

| Need | Why | When |
|---|---|---|
| **Outside Clarity auditor** (professional) | Independence for v2; the team's own commitment | Before outside deposits. Book now for lead time (C14) |
| **Outside light reviewer** for the off-chain signing and deploy path | Independence for P1 hardening sign-off | After Phase C |
| **Legal counsel** (crypto / financial regulation) | Custodial vault for third parties | Before outside deposits (C16) |
| **Third key custodian** (trusted, outside the operating team) | Multisig key 3 | Before the v2 mainnet deploy (C15) |
| **Second engineer** (part-time or contract) | Bus factor; author ≠ reviewer on code; the test debt (B4, B5) is large | Recommended before outside deposits. Until then the lead reviews Matt's PRs and Matt reviews the lead's |
| **Business approval** (both founders) | Change freeze, caps, budget for the audit and legal, go-live | A7, C14, C16, E6 |

## 5. What the lead should do first (personal priorities)

1. **This week, before ~5 Nov:** stop the rotation from running without a key DR decision (A1). Then witness and verify the rotation on chain (A2).
2. **This week:** get `main` protected with a non-author review rule (A3). From then on, review Matt's money-path PRs and have him review yours.
3. **This week:** stand up an off-VPS funds-movement watcher that alerts both founders (A4). Make sure you can engage KILL yourself (A5).
4. **Next 2 weeks:**
   - host baseline review with Matt (A6);
   - hardened deploy (B1);
   - backup and restore drill (B3);
   - governance pack (B7).
5. **Next 2 weeks, in parallel:** scope and book an outside auditor and counsel (C14, C16). These are calendar-bound.
6. **Ongoing:** keep the register, Beads and roadmap consistent. Close nothing without its acceptance evidence.

**What the lead should not do:**
- personally hold a multisig key while also approving v2 changes;
- be the sole reviewer of her own security tooling (A4 and B1 should be reviewed by Matt or the second engineer);
- sign off v2 for outside deposits on her own authority.
