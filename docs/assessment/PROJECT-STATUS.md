# Project status

As of 2026-11-03, `main` at `690c5b0` (2026-11-01). There are 251 commits from 2026-06-11 to 2026-11-01: 239 by Matt, 6 by Hillary (as the fork `unixwhisperer`), and 6 by Dependabot. There are no tags or releases.

## 1. Overview

| Item | Finding | Source |
|---|---|---|
| Purpose | An autonomous, safety-first liquidity manager for Bitcoin-backed markets on Stacks | `README.md` |
| Product | (1) an agent running owner-capital LP positions on Bitflow XYK and HODLMM; (2) a vault so that others can deposit later | `README.md`, `docs/VISION.md` |
| Intended users | Today, the founders only. Later, depositors into the vault | `README.md:151-156` |
| Stage | **Post-pilot, pre-product.** The agent has run live on mainnet since July 2026 (30-day public pilot 28 Aug – 27 Sep). v2 vault on testnet. No outside users | Chain, docs |
| Business model | v2 charges a performance fee over a high-water mark (10% configured on testnet, max 20%) | `VAULT_V2_DESIGN.md`; testnet state |
| Revenue | **None.** The project trades its owner's capital | `README.md` |
| Funding | Stacks Endowment grant: $7,000 in two milestones (M1 $2,800 paid Aug; M2 $4,200 submitted 2026-09-28). **Per Matt; the agreement text has not been seen** | ds-7ba.19 |
| Stakeholders | Matt Glory (founder: engineering, operations, keys); Hillary (co-founder, Web3 security/DevOps/IT lead, formerly the external reviewer); the Stacks Endowment (grantor) | Commits, `8e35f09` |
| External dependencies | Hiro, Bitflow (XYK, HODLMM), FlashStack (sister project), CoinGecko, DefiLlama, OpenRouter, GitHub, Vercel, healthchecks.io, a VPS provider (UNKNOWN), npm | [DEPENDENCIES-AND-BLOCKERS.md](DEPENDENCIES-AND-BLOCKERS.md) §3 |

## 2. Delivery history

| Date (2026) | Milestone | Evidence |
|---|---|---|
| 06-11 | First commit (PoC spike) | git |
| 07 | Agent live on mainnet; FlashStack flash-rebalance tx `1f826abe…` (07-18) | Hiro; `FLASH_REBALANCE.md` |
| 08 | M1 paid (per Matt); HODLMM concentrated position goes live | ds-7ba.19; `WHITEPAPER.md` revision note |
| 08-28 → 09-27 | 30-day public pilot: 60 txs (44 ok), −1.08% vs HODL, 97.3% uptime as self-reported | `PILOT_RESULTS.md`; review snapshot |
| 09-28 | External review findings #1–10; M2 submitted | GitHub issues; ds-7ba |
| 10-05 | v1 vault deployed on mainnet | Chain |
| 10-07 | v1 audit: **NO** for external users (C1, H1–H3, …) | ds-xcr |
| 10-08 → 10-10 | v1 paused and wound down | Chain |
| 10-09 → 10-13 | v2 design reviewed (D1–D14), coded test-first, deployed to **testnet** | ds-xcr.18/.22; `VAULT_V2_TESTNET.md` |
| 10-12 | Workflow change: every change goes through PRs (still self-merged) | git |
| 10-19 → 10-27 | Multisig admin (#18), capital flows (#20), DLMM in-pool rebalance (#21), 19 PRs merged on 10-27 | PRs |
| 10-27 | Key found to have been a 24-word phrase on the VPS and in a browser wallet; `narrow-key` tool | review-38-41 |
| 10-29 → 10-30 | Rotation tool (#43); testnet rehearsal (#45) | PRs |
| 10-30 → 11-01 | DLMM on-chain fee measurement (#46); docs repositioned (#47); reviewer joins as co-founder (#44) | PRs |

## 3. What is built, at what level of proof

The levels: **Implemented** → **Tested** (automated) → **Deployed** → **Monitored** → **Production-validated** (run with real funds, with independent evidence).

| Capability | Implemented | Tested | Deployed | Monitored | Production-validated |
|---|---|---|---|---|---|
| XYK rebalance / LP management | ✅ | Pure logic ✅; I/O ❌ | ✅ VPS | Liveness only | ✅ Pilot, on chain |
| HODLMM concentrated position + recenter | ✅ | Pure ✅; orchestrator ❌ | ✅ VPS (`DLMM_LIVE` value UNKNOWN; recenter txs observed) | Liveness + fail ping | ✅ with incidents (09-11, 09-21) |
| Safety gate (oracle, drawdown, kill) | ✅ | Unit ✅ | ✅ | Halts not alerted | ✅ 25 `safe=false` samples, partial |
| Nonce safety, fee and amount caps | ✅ | ✅ | ✅ | n/a | ✅ |
| AI parameter tuning | ✅ | ❌ | ✅ if key set (UNKNOWN) | ❌ | UNKNOWN; effect nearly nil (slippage only) |
| Flash-loan rebalance | ✅ | Pure ✅ | Dead code | n/a | Demonstrated once (07-18); **paused** |
| Telemetry + public dashboard | ✅ | Maths ✅ | ✅ Vercel | n/a | ⚠ uptime tile now wrong (~63%) |
| Owner capital-flow accounting | ✅ | ✅ | ✅ | n/a | ✅ 4 flows |
| Key rotation tool | ✅ | Plan ✅ | Repo | n/a | Testnet rehearsal only; **mainnet not run** |
| Vault v1 | ✅ | ✅ | Mainnet (paused) | n/a | Retired after audit |
| Vault v2 + multisig | ✅ | ✅ 33 tests | **Testnet only** | n/a | Testnet lifecycle exercised; **2 new findings** (W-01, W-02) |
| v2 deploy / ops tooling | ✅ | ❌ | Testnet | n/a | Not mainnet-ready (W-03) |
| Deploy scripts | ✅ | ❌ | Used by hand | n/a | Fresh install not reproducible (ds-7ba.23) |
| Backup / DR | ❌ | ❌ | ❌ | ❌ | ❌ |
| Funds-movement monitoring | ❌ | ❌ | ❌ | ❌ | ❌ |

## 4. Open tracked work before this assessment

| Beads | Item | Status |
|---|---|---|
| ds-xcr.15 | Production gate: external deposits | Open (now superseded by the G1–G8 gates; linked) |
| ds-xcr.12 | v1/v2 docs out of date | Open |
| ds-7ba.19 | Grant agreement missing; FLASH_REBALANCE.md contradictions | Open (blocked on Matt) |
| ds-7ba.21 | XYK trade ceiling resets on restart | Open (extended by DSA-07 to the drawdown baseline) |
| ds-7ba.23 | install.sh `npm install`, missing journal dir | Open |
| ds-7ba.24 | Hot-key custody: rotation pending | Open |
| ds-7ba.25 | Stale docs; legacy spike mispricing | Open |

None of these were closed by this assessment. Their status at `690c5b0` is unchanged from the 2026-10-29 recheck: the eight new commits since then do not touch them.

## 5. Honest summary

**What DeepStack has:**
- a working, carefully disclosed autonomous LP agent with strong pure-logic tests;
- a well-designed v2 vault on testnet;
- a culture of fixing and disclosing findings.

**What it lacks** are the things that turn a solo-run pilot into an operable service: separation of duties, a protected deploy path, key recovery, funds-movement monitoring, backups, incident procedures, and independent assurance.

**None of these is hard engineering. All of them are prerequisites for outside capital.**
