# Outreach drafts: auditor and counsel (C14, C16)

**Status:** DRAFTS for the lead to send, 2026-11-03. Nothing has been sent. Send from your own account, after Matt agrees the budget. Share the full engagement package only under NDA.

## 1. Auditor shortlist (published Clarity work; verify each before contacting)

| Firm | Why on the list | Where to look |
|---|---|---|
| **Clarity Alliance** | Reports on core Stacks components (sBTC, Nakamoto VM) and DeFi vaults (Hermetica) | [clarityalliance.org](https://www.clarityalliance.org/), [reports](https://clarityalliance.org/reports/filter/clarity) |
| **CoinFabrik** | Stacks PoX and Signer audit reports; authors of the STACY Clarity static analyser (also a candidate for our CI) | [reports](https://www.coinfabrik.com/smart-contract-audit-reports/) |
| **Set Dev** | Clarity audits of Stacks DeFi (STXCITY 2025, Granite 2024) | [audits](https://www.setdev.com/audits) |
| **NCC Group / Least Authority** | Named by the Stacks Foundation as trained Clarity auditors | [Stacks Foundation audit page](https://stacks.foundation/smart-contract-audits) |

**Independence check before engaging:**
- no prior work for DeepStack, FlashStack or the founders;
- disclose any work for Bitflow;
- the auditor must not be anyone who has reviewed DeepStack before.

**Also ask the Stacks Foundation** whether its audit programme can fund or subsidise part of the engagement. Its developer page describes formal third-party audits by these providers.

### Email draft (auditor)

> **Subject:** Audit request: Clarity epoch vault (≈ 660 LOC) on Stacks, DeepStack
>
> Hello,
>
> We're DeepStack, an autonomous liquidity manager on Stacks (github.com/mattglory/deepstack). We'd like to book an independent audit of our v2 deposit vault before it accepts any outside funds.
>
> - **Scope:** `deepstack-vault-v2.clar` and its SIP-010 share token (about 660 lines of Clarity 3), plus a light review of the TypeScript tooling that deploys and initialises it and signs its 2-of-3 multisig admin transactions.
> - **Status:** testnet only. We will freeze a tagged commit for the audit once our current fixes are merged, within the next few weeks.
> - **What we provide:** a design note with decision history, a threat model, the invariants we believe hold, a findings register from prior internal reviews (all fixed or tracked), and 150 Clarinet tests including seeded invariant runs.
>
> Could you tell us:
> - your availability and expected duration;
> - a fixed-fee or day-rate quote;
> - whether a re-review of fixes is included;
> - whether the report can be published.
>
> We are happy to sign an NDA before sharing the full package.
>
> Best regards,
> Hillary, security and infrastructure lead, DeepStack

## 2. Counsel

**Choosing counsel:** look for a firm or lawyer with crypto-asset and investment-fund regulatory experience in the founders' jurisdictions. Fill these in before choosing; they also decide which regimes apply (collective investment, VASP, securities).

The briefing to send after engagement is `LEGAL-BRIEFING.md`. Matt must first fill in: jurisdictions, whether v1 ever held third-party deposits, and the grant agreement.

### Email draft (counsel)

> **Subject:** Regulatory advice request: crypto-asset vault (pooled deposits, performance fee) before launch
>
> Hello,
>
> We're a two-founder team building DeepStack, software that manages liquidity on decentralised exchanges on the Stacks blockchain. Today it trades only our own funds. We're considering opening a smart-contract vault to outside depositors:
> - pooled STX deposits;
> - discretionary trading of up to 50% of the pool by our software;
> - a performance fee.
>
> Before anything launches we'd like advice on:
> - licensing and registration;
> - securities questions around the vault's share tokens;
> - AML/KYC;
> - disclosures and terms;
> - personal liability and incorporation;
> - tax.
>
> We have a factual briefing and the technical design ready to share under engagement.
>
> Could you let us know whether this is within your practice, your availability, and your fee structure?
>
> Best regards,
> Hillary, DeepStack

## 3. After sending

- Record dates and replies in Beads: `ds-rmp.3.14` (auditor) and `ds-rmp.3.16` (counsel).
- Once an auditor is chosen, cut the audit tag after #59 and #60 merge, and send `AUDIT-ENGAGEMENT-PACKAGE.md` under NDA.

## 4. Evaluation of the shortlist (checked 2026-11-04; nothing sent, nobody engaged)

Public facts only, from each firm's published reports and the Stacks Foundation pages. Pricing, availability, methodology detail and remediation support are **unknown for every firm** until they reply. Ask all of them the same questions (package §6) so the answers compare.

| Firm | Clarity evidence found | Fits which lot | Independence note | Open questions |
|---|---|---|---|---|
| **Clarity Alliance** | Most Stacks DeFi work found: Hermetica vaults (2026-01-27), StackingDAO incl. upgrade, Bitflow XYK (2024-06), Stableswap (2025-03), Stableswap Staking (2024-09) | Lot 1 (strongest vault-specific record) | **Audited Bitflow**, whose pools our post-conditions and swaps depend on: disclose; arguably useful context, not a conflict for our contract | Re-review included? Publication? Day rate? |
| **CoinFabrik** | Stacks core: PoX-4 (2024-03, final 2025-01), LibSigner (2025-04); Foundation-trained | Lot 1; possibly Lot 2 (they review off-chain code too) | None found | DeFi vault references? STACY attribution (unconfirmed) |
| **Set Dev** | A Stacks forum post offering Clarity audit capacity; **no published reports found** this session (setdev.com not reachable via search). The STXCITY/Granite claim in §1 is unverified | Lot 1 only if they show reports | Unknown | Ask for 2 public reports + references first |
| **NCC Group** | Stacks blockchain + wallet audit (2020); Foundation-trained | **Lot 2** (infra, key management, opsec: their core practice) | None found | Clarity team still active? Small-engagement minimums |
| **Least Authority** | ALEX protocol contracts; Magic Protocol bridge used by Bitflow (2023-01); Foundation-trained | Lot 1 or Lot 2 | **Audited infrastructure Bitflow uses**: disclose | Current Clarity capacity |

**Recommendation for the lead:**
- Request quotes from **Clarity Alliance and CoinFabrik for Lot 1**, and from **NCC or Least Authority for Lot 2**.
- Ask Set Dev only for published reports first.
- Ask the Stacks Foundation (clarity@stacks.org) whether its audit programme can subsidise either lot.
- Engage nobody until Matt agrees the budget; record each reply in ds-rmp.3.14.

Sources:
- [Clarity Alliance site](https://www.clarityalliance.org/) and [reports](https://clarity-alliance.github.io/audits/)
- [Bitflow audits list](https://docs.bitflow.finance/bitflow-documentation/resources/audits)
- [CoinFabrik PoX-4 report](https://2842511454-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FH74xqoobupBWwBsVMJhK%2Fuploads%2Fgit-blob-e9678769eadb5de09cc9a02c006f1fa9109657ad%2FCoinfabrik%20-%20Stacks%20PoX.pdf?alt=media)
- [Stacks Foundation audits page](https://stacks.foundation/smart-contract-audits)
- [Least Authority: ALEX audit](https://leastauthority.com/blog/audit-of-alex-protocol-smart-contracts-for-alex/)
- [Stacks forum: SetDev post](https://forum.stacks.org/t/clarity-engineering-auditing/18348)
- [NCC Group Stacks audit 2020](https://assets.stacks.org/NCC_Group_Stacks_Blockchain_Audit_Report_2020-11-23_v1.0.pdf)
