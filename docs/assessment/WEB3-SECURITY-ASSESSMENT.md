# Web3 security assessment

Baseline `690c5b0`, assessed 2026-11-03.

**Method:**
- Manual review of `contracts/*.clar` and the signing tooling.
- On-chain source diff and read-only state reads (Hiro API).
- The Clarinet suite (127/127).
- Four new simnet probes, kept in `.beads/review/assessment-2026-11-03/zz-probe-new.test.ts`.

**What it builds on:** the October 2026 review (`.beads/review/vault-audit/`, Beads epic `ds-xcr`). Items fixed there are cited, not re-derived. Full working notes: [annex/A2-contracts.md](annex/A2-contracts.md).

> Passing tests are not evidence of security. The 127 Clarinet tests show that the cases the authors thought of behave as intended. The seeded invariant runs check **solvency**, not **fairness between holders**, which is why finding W-01 below is not caught by them.

> **Independence caveat.** The October review was done by an outside reviewer who has since joined DeepStack as a co-founder (`README.md:151-156`, commit `8e35f09`). This assessment was produced for the team's own technical lead, so it is an **internal** assessment. It does not satisfy the "outside review before outside deposits" commitment (`docs/VAULT_V2_DESIGN.md:310`).

## 1. Smart contract inventory

| Contract | Role | LOC | Network | Contract id | On-chain = repo HEAD | Live state (2026-11-03) |
|---|---|---|---|---|---|---|
| `deepstack-vault` (v1) | Single-admin STX vault | 435 | Mainnet | `SP23PF43…WK60.deepstack-vault` | Identical | Deposits paused, total-assets 0, **admin = agent hot key** |
| `deepstack-vault-token` (v1) | dsSTX share token | 128 | Mainnet | `SP23PF43…WK60.deepstack-vault-token` | Identical | Supply 0 |
| `deepstack-rebalance-receiver` | FlashStack STX flash-loan receiver | 171 | Mainnet | `SP23PF43…WK60.deepstack-rebalance-receiver` | Code identical, header comment differs | **Still approved** on `flashstack-stx-core`; owner = hot key (immutable) |
| `deepstack-vault-v2` | Epoch vault, multisig admin, strategy, guardian, timelock, write-off | 595 | **Testnet only** | `ST2ZBFNY…deepstack-vault-v2` (+ rehearsal `ST3AH6PK…`) | Identical | Admin = 2-of-3 `SN1X3J…`; ledger = actual balance (114.630224 STX) |
| `deepstack-vault-v2-token` | dsSTX2 shares | 68 | Testnet only | `ST2ZBFNY…deepstack-vault-v2-token` | Differs by design (`impl-trait` line) | **The mainnet token text has never been deployed live** |

- Clarity 3, epoch 3.4.
- None of the contracts are upgradeable. Migration means a new contract plus a voluntary exit; the v1 → v2 wind-down was completed 2026-10-10.
- There are no on-chain oracles. v2 makes no external contract calls except to its own token.

## 2. Threat model

**Assets:**
- **A1**: agent wallet funds (STX, sBTC, USDCx, XYK LP, DLMM LP).
- **A2**: future v2 depositor funds.
- **A3**: integrity of the public performance claims (grant evidence, investor trust).
- **A4**: control of the contract roles (v1 admin, receiver owner, v2 admin, strategy, guardian, deployer).

**Adversaries:**

| Adversary | Capability | Most relevant targets |
|---|---|---|
| T1. External attacker with code execution on the VPS | Via SSH credential theft, a supply-chain compromise in `install.sh` / npm, or a provider breach. Reads `.env` and signs anything | A1 fully; A4 for every role the hot key holds; A3 via the gist token |
| T2. GitHub account or maintainer compromise | Push to unprotected `main`; it runs as root at the next `install.sh` | Becomes T1 |
| T3. Malicious or compromised data provider | Hiro or a fallback RPC, CoinGecko, DefiLlama, OpenRouter | Mis-sized or poorly protected trades within the caps; withdraw triggers; slippage loosened by the AI |
| T4. On-chain MEV / pool manipulator | Moves the XYK or DLMM pool around agent transactions | Sandwiching within slippage; forcing DLMM recenters; min-out = 1 on the DLMM withdraw |
| T5. Vault depositor (v2, future) | Deposits, requests, observes the mempool | W-01 recovery sandwich; griefing via `settle-overdue` |
| T6. Insider or key-holder error | Mistyped principal, wrong network, undecided signer | W-02, W-03; multisig key-3 custody |
| T7. Third-party protocol risk | Bitflow XYK/DLMM, FlashStack admin, sBTC, USDCx | Behaviour of contracts the agent calls in Allow mode |

## 3. Attack surface and trust boundaries

```mermaid
flowchart LR
  subgraph Ppl["People and keys"]
    OP[Operator: Matt<br/>root SSH, GitHub admin,<br/>deploys, signs]
    SEC[Security lead: Hillary<br/>reviewer turned co-founder]
    K3[Multisig key 3 holder<br/>UNDECIDED]
    HW[HW wallet signing<br/>NOT PROVEN, R18-2]
  end
  subgraph Host["VPS trust zone (root = key)"]
    KEY[(Agent hot key SP23PF43…<br/>phrase was exposed: .env + browser wallet)]
    AGT[Agent process]
    GT[(Gist PAT, OpenRouter key,<br/>healthcheck URL)]
  end
  subgraph Supply["Code supply"]
    GH[GitHub main<br/>UNPROTECTED, self-merge]
    NPM[npm registry<br/>npm install as root]
  end
  subgraph Data["Data providers (trusted for every number)"]
    HIRO[Hiro API]
    CG[CoinGecko]
    DL[DefiLlama]
    OR[OpenRouter]
  end
  subgraph Mainnet
    XYK[Bitflow XYK]
    DLMM[Bitflow DLMM]
    FS[FlashStack core]
    V1[v1 vault: admin = hot key]
    RCV[receiver: owner = hot key, still approved]
  end
  subgraph Testnet
    V2[v2 vault + token]
  end
  subgraph Public
    DEP[Future depositors]
    DASH[Dashboard viewers]
  end

  GH -- "git pull as root" --> Host
  NPM -- "install scripts as root" --> Host
  OP -- "ssh root" --> Host
  KEY --> AGT
  AGT -- "Allow mode, input-leg caps only" --> XYK & DLMM
  AGT -. "dead code" .-> FS --> RCV
  KEY -. "admin" .-> V1
  KEY -. "owner" .-> RCV
  HIRO -- "reserves, quotes, token ids" --> AGT
  CG -- "reference mid" --> AGT
  DL -- "USD sizing" --> AGT
  OR -- "params: slippage up to 3%" --> AGT
  AGT -- "PATCH" --> GIST[(gist)] --> DASH
  OP & SEC & K3 -.-> HW -.-> V2
  DEP -- "deposit/request/claim" --> V2
```

**Top attack paths, ranked by impact × plausibility:**
1. **VPS root, so the key, so all of A1.** Root is reachable three ways: unprotected `main` pulled by `install.sh`; root `npm install` with install scripts; root SSH. This is the dominant path. On-chain caps do **not** limit a thief who holds the key.
2. **Exposed old phrase.** It was in the VPS `.env` until at least 2026-10-27 and imported into a browser wallet. Rotation is not run. Anyone who obtained that phrase controls A1 today.
3. **RPC or data provider manipulation** (T3), bounded by the per-trade caps: 50 STX or 0.0015 sBTC per XYK swap, DLMM ≤ $250 by default, `--max-trades 60` per process.
4. **v2 recovery sandwich** (W-01) once outside deposits exist.

## 4. Privilege and role analysis

| Role | Holder today | Powers | Timelock | Blast radius | Concern |
|---|---|---|---|---|---|
| Agent hot key | VPS `.env` (and formerly the browser wallet) | Spend all agent funds; v1 admin; receiver owner; v2 guardian (planned) | None | 100% of A1 | Not rotated; no off-host backup plan for the new key (**DSA-01**) |
| v1 admin | Hot key | Unpause deposits, sweep to strategy, queue/confirm changes | 39,660 blocks for changes | 0 TVL today; could unpause and bait users | Rotation leaves it on the old key (W-04) |
| Receiver owner | Hot key, immutable | `arm`, `rescue-*` | None | 0 balance | Still FlashStack-approved; old audit #1 (repays to the caller-supplied `core`) remains in the bytecode, gated by the caller check |
| v2 DEPLOYER | Whoever deploys; the CLI uses `STACKS_PRIVATE_KEY` | One-shot `initialize` of every role | None | **Total**, if front-run or mis-initialized | W-03 |
| v2 admin | 2-of-3 native multisig | Sweep (≤ 50%, ceiling 80%), queue changes, unpause | 1008 burn blocks for changes; unpause is **immediate** | Up to 50% of assets per epoch (to the strategy) | Hardware-wallet signing unproven; key-3 holder undecided |
| v2 strategy | Dedicated wallet (holder and location UNKNOWN) | Receives swept STX, reports the return, `recover-from-strategy` | None | Up to 50% of assets per epoch, then self-reported P&L | Custody UNKNOWN; W-01 |
| v2 guardian | Planned: hot key | Pause deposits and sweeps | None | DoS only | Acceptable |
| Anyone | Any principal | `settle-overdue` after 432 blocks; `confirm-*` after maturity | n/a | Griefing | W-05 |
| FlashStack admin | Sister project; holder UNKNOWN | Fee (≤ 10%), pause, whitelist | UNKNOWN | Receiver route | Same owner? MISSING EVIDENCE |

## 5. Findings (Web3)

Prior closed findings were re-checked at HEAD and confirmed fixed in v2 code: C1, H1–H3, M1–M2, L1–L5 and D1–D14. The register IDs (DSA-xx) refer to [RISK-REGISTER.md](RISK-REGISTER.md).

| ID | DSA | Finding | Type | Severity | Evidence |
|---|---|---|---|---|---|
| W-01 | DSA-15 | `recover-from-strategy` is callable at any idle time and steps the price per share. A depositor can sandwich it. Probe P1: attacker +16.67 STX, existing holder 100 → 83.33 STX | **Confirmed** (simnet); exploitability potential | Medium before outside deposits | `deepstack-vault-v2.clar:404-415, 221-227, 494` |
| W-02 | DSA-17 | Strategy, guardian and fee-recipient changes need no acceptance by the new principal. A mistyped strategy receives the next sweep (probe P3) | Confirmed | Low | `:574`, `:373` |
| W-03 | DSA-16 | The DEPLOYER can front-run `initialize`. The CLI deploys from the agent key, and `initialize` with no arguments sets admin, guardian and fee recipient = deployer | Potential | **High** if it happens | `:187-189`; `src/m1/vault-v2-cli.ts:191` |
| W-04 | DSA-18 | Rotation moves balances only. The old key stays v1 admin and receiver owner, and FlashStack still approves the receiver | Confirmed | Low | `rotate-key-cli.ts`; on-chain reads |
| W-05 | n/a | `settle-overdue` can front-run a late strategy return (griefing only) | Confirmed | Info | `:395` |
| W-06 | n/a | Overflow in settlement after a ~1e11× drop in price per share would deadlock the vault. Practically unreachable; untested | Potential | Info | `:441,446,138` |
| W-07 | n/a | Tokens or STX sent straight to the vault are stranded | Confirmed | Info (disclose) | probe P4 |
| W-08 | DSA-09 | Agent transactions use Allow mode with caps on the input leg only. The DLMM withdraw has no post-conditions and min-out = 1 | Potential | Medium | `actions.ts:73`; `dlmm-execute.ts:21`; `dlmm-recenter-exec.ts:466-476` |
| W-09 | DSA-10 | DLMM token principals, asset names and decimals come from the RPC with no allow-list, and feed trait arguments, caps and USD sizing | Potential | Medium | `dlmm-read.ts:229-231`; `dlmm-recenter-exec.ts:114-123` |
| W-10 | DSA-11 | Single oracle (CoinGecko), no staleness check. XYK min-out comes only from the RPC quote. The DLMM open and withdraw run before any DLMM-pool reference check | Potential | Medium | `safety.ts:30-64`; `quotes.ts`; `dlmm-recenter-exec.ts:447,466` |
| W-11 | DSA-26 | No chain-id assertion in the v2 CLI or the multisig `sign`. The DLMM agent path signs mainnet regardless of `STACKS_NETWORK`. `vault-v2-cli` uses Allow mode for every call, mainnet included | Confirmed | Low | `vault-v2-cli.ts:118-122`; `agent.ts:277-295` |
| W-12 | DSA-02 | The agent key's recovery phrase was exposed (VPS `.env`, browser wallet). Rotation is tooled and rehearsed on testnet but **not run**. The wallet is unchanged, and the last agent tx was 2026-10-27 | Confirmed exposure (no evidence of compromise) | High | ds-7ba.24; Hiro |
| W-13 | DSA-01 | After rotation, the new key exists only on the VPS by design, so losing the VPS loses the funds | Confirmed design gap | High | `rotate-key-cli.ts:18`; `PILOT_DEPLOY.md:36-37` |
| W-14 | DSA-19 | v2 mainnet signing has not been proven with hardware wallets. The key-3 holder is undecided. Strategy key custody is UNKNOWN | Missing evidence | High (gate) | `VAULT_V2_DESIGN.md:56-59`; R18-2 |

## 6. Security testing maturity

| Practice | Status | Evidence |
|---|---|---|
| Unit tests (contracts) | **Yes**: 127 | `clarinet/tests/*` |
| Adversarial regression tests | **Yes**: FINDING/FIXED pairs from the October audit | `audit-vault.test.ts`, `vault-v2.test.ts` |
| Fuzz / property testing | **Partial**: an LCG-seeded random sequence, 5 seeds × 70 steps, 3 fixed actors, no donations, solvency invariants only | `vault-v2.test.ts:460-519` |
| Invariant on value transfer between holders | **No** | Would have caught W-01 |
| Static analysis (Clarity) | **No**: no linter, and `clarinet check` is not in CI | `.github/workflows/ci.yml` |
| Static analysis (TypeScript) | CodeQL JS/TS weekly and on PRs | `security.yml` |
| Symbolic execution / formal verification | **No** | n/a |
| Professional third-party audit | **None** | `README.md:151-156` |
| Independent review | October 2026 (now internal; the reviewer joined the team) | `8e35f09` |
| Bug bounty | **None** | n/a |
| Vulnerability disclosure policy (SECURITY.md) | **None** | n/a |
| Vulnerability tracking | Local Beads only (no remote), plus closed GitHub issues | `.beads/` |
| Security sign-off process | **None defined** | n/a |

## 7. Audit readiness

| Criterion | Status | Notes |
|---|---|---|
| Frozen, tagged commit for the audit | Not ready | No tags or releases exist |
| Specification | **Ready**: `VAULT_V2_DESIGN.md` is detailed and decisions are recorded (D1–D14) | Needs updates for W-01 and W-03 |
| Threat model | Ready (this document) | Should be adopted by the team |
| Test suite | Good for unit and regression; weak for property testing | Add the value-transfer invariant |
| Known-issues list | Partially: findings are in Beads and review docs | Needs one consolidated known-issues file for the auditor |
| Deployment plan | **Not ready**: no mainnet runbook for v2; the CLI has no commit pin | ds-xcr.12 |
| Scope | Unclear | Should include v2 + token and the strategy/agent signing path, not only the Clarity |

**Verdict:** v2 is **close to audit-ready for the Clarity code**, after W-01 and W-03 are fixed and the commit is tagged. The deployment and key-management process is **not** audit-ready.

## 8. Pre-mainnet security checklist (v2 and outside deposits)

Each item is required before any non-owner deposit.

1. [ ] Agent key rotated, with an off-host backup of the new key under documented custody (DSA-01, DSA-02).
2. [ ] Confirm that no multisig key, `OWNER_WITHDRAW_ADDRESSES` entry or strategy key derives from the old phrase.
3. [ ] v1 admin moved off the old key, or v1 publicly marked dead on chain. FlashStack asked to de-approve the old receiver (W-04).
4. [ ] W-01 fixed: gate `recover-from-strategy` on deposits being paused or on a written-off epoch, and timelock `unpause-deposits` after a write-off. Add a value-transfer fuzz invariant.
5. [ ] W-02 fixed: two-step acceptance for the strategy (or a mandatory 1-µSTX sweep rehearsal after any change).
6. [ ] W-03 process: deploy from a fresh, never-exposed key. Run deploy, link and initialize back to back with all four principals explicit; refuse admin = deployer; verify `get-state` / `get-vault-contract` before any deposit.
7. [ ] Deployment tooling pins a clean git commit, records the sha256 of each source, asserts the chain-id against `/v2/info`, and diffs the on-chain source after deploy.
8. [ ] The exact mainnet token bytes are dry-run against the real SIP-010 trait.
9. [ ] Hardware-wallet 2-of-3 signing proven end to end on testnet with the real devices, including `sweep` and `accept-admin-change` (R18-2).
10. [ ] Key-3 holder decided: outside the operating team, documented privately.
11. [ ] Strategy key custody documented. Strategy transactions use Deny mode with exact post-conditions.
12. [ ] v2 disclosure, v2 mainnet runbook and v2 audit doc written. v1 docs marked as v1 (ds-xcr.12).
13. [ ] SECURITY.md with a contact and a disclosure policy. `clarinet check` in CI.
14. [ ] **Independent review from outside the team, plus a professional audit, of the tagged commit.** Findings closed or explicitly accepted by a named approver.
15. [ ] One gain and one loss round trip on mainnet with owner capital, txids recorded.
16. [ ] Deposit site transaction construction reviewed (Deny mode, exact post-conditions). It is not in this repository.
17. [ ] Legal and regulatory review of operating a custodial vault for third parties (DSA-33).
