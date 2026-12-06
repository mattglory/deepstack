# Briefing for legal counsel (roadmap C16 preparation)

**Status:** DRAFT, 2026-11-03, for the founders to review before sending.

**What it is:** this document sets out **facts and questions only**. It contains no legal conclusions; those are for counsel.

## 1. Who we are

- DeepStack: two co-founders (Matt Glory, operator and engineer; Hillary, security and infrastructure lead).
- **To be provided by the founders:** jurisdiction of incorporation, if any, and each founder's country of residence.
- Funded so far by a Stacks Endowment grant of $7,000 in two milestones (per the founder; agreement text to be attached).

## 2. What exists today

| Activity | Facts |
|---|---|
| Owner-funded trading agent | Software that, every 30 minutes, provides and rebalances liquidity on two decentralized exchanges on the Stacks blockchain (Bitflow sBTC/STX pool and Bitflow HODLMM sBTC/USDCx pool), **using only the founders' own funds**, from one wallet the founders control. No third-party money. No fees charged. Running since July 2026 |
| Public pilot | 28 Aug – 27 Sep 2026. Results published (−1.08% vs simply holding). A public dashboard shows live performance |
| v1 deposit vault | Smart contract deployed on mainnet 2026-10-05. **Third-party deposits: to be confirmed by the founders.** Deposits were paused 2026-10-08 after a security review; it was wound down (0 balance). Repository docs once described it as "non-custodial"; the founders now agree it was custodial in practice |
| v2 deposit vault | Smart contract on **testnet only**. Not available to the public |

## 3. What is proposed

The v2 vault on mainnet:
- **Deposits:** members of the public deposit STX and receive transferable share tokens.
- **Strategy:** up to 50% of the pooled STX (hard ceiling 80%) is moved to a wallet controlled by the team's strategy key and traded by the agent.
- **Returns:** the strategy returns capital at the end of each epoch (≤ about 3 days). Holders can exit with a delay of up to about 5 days.
- **Fee:** a **performance fee** (currently 10%, maximum 20%) on gains above a per-share high-water mark, paid in shares to the team.
- **Control:**
  - the contract is administered by a 2-of-3 multisig: two founders plus one independent key holder;
  - parameter changes are timelocked for about 7 days;
  - the team can pause deposits but cannot block withdrawals.
- **Custody:** the strategy wallet is custodial. While capital is deployed, holders rely on the team to return it.
- **Initial size:** capped (e.g. 500 STX; launch value to be decided).

## 4. Questions for counsel

1. In our jurisdictions, and those of likely depositors, does operating the v2 vault as described (pooled third-party funds, discretionary trading by the team, a performance fee) require registration, licensing or exemption? For example as a collective investment scheme or fund manager, an investment adviser or portfolio manager, a money transmitter, or a virtual-asset or crypto-asset service provider.
2. Do the transferable share tokens raise securities-law questions?
3. Does any of today's owner-only activity require anything? (Trading our own funds; a public performance dashboard; the pilot write-up.)
4. Must we restrict access by geography (geo-blocking, terms excluding certain countries), or by investor type (accredited or professional only), or cap the size?
5. What disclosures, terms of service and risk warnings are required or advisable? We have a draft vault disclosure. We want to describe custody, strategy risk, smart-contract risk, fees and exit timing accurately.
6. What liability do the founders carry personally? Should we incorporate first, and where?
7. AML/KYC obligations, if any, for deposits and withdrawals.
8. Tax treatment of the performance fee paid in shares, and reporting duties.
9. Does the Stacks Endowment grant agreement impose any terms on commercialisation? (Agreement text to be provided.)
10. Anything that should stop us from launching even a small, capped, invited-only version.

## 5. Documents we can provide

- Vault design note.
- Vault disclosure draft.
- Pilot results.
- Independent audit report (when available).
- Grant agreement (to be obtained).
- Repository: public at `github.com/mattglory/deepstack`.

## 6. What we need back

A written opinion or advice letter covering §4, and the conditions under which a launch would be permissible. **Outside deposits will not be accepted before this is received** (production gate G7).
