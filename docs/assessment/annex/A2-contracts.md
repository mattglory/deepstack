> Annex to the 2026-11-03 assessment. Working notes from a read-only discovery pass at `690c5b0`. Findings here are consolidated, verified and ranked in [../RISK-REGISTER.md](../RISK-REGISTER.md); where they differ, the register wins. Paths under `scratchpad/` are local evidence copied to `.beads/review/assessment-2026-11-03/` (git-excluded).

# DeepStack Clarity contracts: security assessment (read-only)

- Repo: `/home/unixx/Desktop/Workspace/Matt/deepstack`, HEAD `690c5b0` (2026-11-01). Assessment date 2026-11-03.
- Scope: `contracts/*.clar`, `clarinet/`, the v2 deploy/admin tooling (`src/m1/vault-v2-cli.ts`, `src/m1/vault-v2-multisig-cli.ts`), and the receiver exec path (`src/m2/flash-rebalance-exec.ts`).
- Builds on the October 2026 review (`.beads/review/vault-audit/*`). Items already raised there are cited, not re-derived.
- Method:
  - Manual review.
  - On-chain source fetch and diff (Hiro `/v2/contracts/source`), plus read-only `call-read`.
  - The Clarinet suite, run on a scratch copy of the repo.
  - Four new simnet probes, also on the scratch copy (`scratchpad/run/clarinet/tests/zz-probe-new.test.ts`).
- Nothing was signed or broadcast, and no repo file was changed.
- Labels:
  - **CONFIRMED**: reproduced, or read directly from code or chain.
  - **POTENTIAL**: a plausible risk that depends on conditions or operations.
  - **MISSING EVIDENCE**: could not be verified from here.
- Passing tests are not evidence of security. 127/127 Clarinet tests pass at HEAD, which only says that the cases the authors thought of behave as they intended.

---

## 1. Smart contract inventory

| Contract (repo) | Responsibility | LOC | Deployed | Deployer / contract id | On-chain source vs repo HEAD | Key on-chain state (2026-11-03) |
|---|---|---|---|---|---|---|
| `contracts/deepstack-vault.clar` (v1) | Single-admin STX vault (sweep to strategy, shares, fee) | 435 | **Mainnet**, block 9124207 | `SP23PF43T06AH0BA2XD7XYKH16GECH242S238WK60.deepstack-vault` | **Identical** (sha256 `79607f80…`) | admin = `SP23PF43…WK60` (the agent hot key); deposits-paused **true**; strategy-paused false; total-assets 0; capital-at-strategy 0; pending withdrawals 0; pending-admin none; STX balance 0 |
| `contracts/deepstack-vault-token.clar` (v1) | dsSTX share token, vault-gated mint/burn | 128 | **Mainnet**, block 9124201 | `SP23PF43…WK60.deepstack-vault-token` | **Identical** (`69edf0fa…`) | total supply 0 |
| `contracts/deepstack-rebalance-receiver.clar` | FlashStack STX flash-loan receiver: borrow STX, Bitflow XYK swap to sBTC, repay from the operator wallet | 171 | **Mainnet**, block 8579048 | `SP23PF43…WK60.deepstack-rebalance-receiver` | **Code identical**. The only diff is the header comment: on-chain line 1 reads "DRAFT, NOT YET DEPLOYED", the repo has a 6-line STATUS block | owner = `SP23PF43…WK60` (immutable); pending none; STX 0, sBTC 0. **Still `is-approved-receiver = true` on `flashstack-stx-core`**; the core is not paused (fee 5 bps, reserve ~75.3 STX, 22 loans in total). Last receiver txs: arm + flash-loan pairs on 2026-10-07/08 |
| `contracts/deepstack-vault-v2.clar` | Epoch-settled STX vault: multisig admin, strategy, guardian, timelock, write-off | 595 | **Testnet only** (two instances). **Not on mainnet**: `SP23PF43…/deepstack-vault-v2` returns HTTP 404 | `ST2ZBFNYZASTNQHSQSDV2NC04Y0513GVV5SHK3W5A.deepstack-vault-v2` (block 706981); rehearsal `ST3AH6PKM896NMXRP4VA8RW5C2EMFQB5QHT54KXVS.deepstack-vault-v2` (block 733421) | **Both byte-identical** to HEAD (`19b16b7c…`) | ST2ZBFNY: admin `SN1X3JWJ…M4JQD` (the 2-of-3), guardian and fee-recipient `ST2ZBFNY…` (single test key), strategy `ST1M6DDC…T85FB`, epoch 6, IDLE, total-assets 113.615082 STX, ringfenced 1.015142, vault-stx 114.630224 = actual STX balance (the ledger invariant holds on chain), supply 109.915560978, pps 1.0337, hwm 1.0450, fee 1000 bps, max-tvl 500 STX, nothing pending. ST3AH6PK: admin the same multisig, fee 1500 bps, total-assets 51 STX |
| `contracts/deepstack-vault-v2-token.clar` | dsSTX2 shares (9 dp), mint/burn gated by contract-caller == linked vault | 68 | Testnet only (two) | `ST2ZBFNY…/deepstack-vault-v2-token`, `ST3AH6PK…/deepstack-vault-v2-token` | **Differs by design on line 11**: the testnet `impl-trait` points at a local trait copy, substituted at deploy by `vault-v2-cli.ts:160-163`. Not byte-identical to the repo, so the mainnet token source has never been deployed anywhere | linked vault = `ST2ZBFNY….deepstack-vault-v2` |
| `contracts/testnet/sip-010-trait…` | Testnet copy of the Bitflow SIP-010 trait | n/a | Testnet | `ST2ZBFNY…` | not diffed | n/a |

- Clarity version: every contract uses `clarity_version = 3`, `epoch = "3.4"` (`clarinet/Clarinet.toml:13-36`). The CLI hard-codes `clarityVersion: 3` (`vault-v2-cli.ts:166`).
- D10 (use `as-contract?` with allowances, Clarity 4) was not adopted.

## 2. Privileged functions and roles

### deepstack-vault-v2 (`contracts/deepstack-vault-v2.clar`)

| Function (line) | Who can call | Effect | Timelock? | Blast radius |
|---|---|---|---|---|
| `initialize` (187) | `DEPLOYER` (tx-sender at deploy), once | Sets admin, strategy, guardian and fee-recipient. No validation (distinct roles, not the deployer) | No | **Total.** A wrong or hostile admin or strategy captures every future sweep. See N3 |
| `sweep` (355) | admin (tx-sender) | Sends ≤ max-deploy-bps × A (50% now, ceiling 80%) to the strategy and opens an epoch. Requires IDLE, sweeps not paused, nothing pending, drawdown check | No (bounded by the cap and drawdown block) | ≤ 50% (or 80%) of A per epoch, then trust in the strategy |
| `return-from-strategy` (381) | strategy | Settles the epoch with a self-reported return (D11) | No | Strategy can under-return (slow skim, D5) |
| `recover-from-strategy` (404) | strategy, any IDLE time | Adds STX to A with no fee and no pause condition | No | **Sandwichable step change in PPS** (N1) |
| `settle-overdue` (395) | **anyone**, after 432 burn blocks | Write-off settle: deposits refunded, withdrawals returned unpriced, deposits paused | No | Griefing: pauses deposits until the admin unpauses (P2) |
| `pause-deposits` / `pause-sweeps` (488/491) | guardian or admin | Pause | No | DoS only |
| `unpause-deposits` / `unpause-sweeps` (494/497) | admin | Unpause | **No timelock** | Unpausing deposits before a recovery defeats D12 (N1) |
| `queue-*` (513-546) | admin, IDLE, initialized | Queues max-tvl (unbounded), fee-bps ≤ 2000, max-deploy-bps ≤ 8000, fee-recipient, strategy, guardian, admin, resume | Queued; 1008 burn blocks | While anything is pending, sweeps are blocked (`no-change-pending`, 361) |
| `confirm-*` (554-583, 591) | **anyone**, after maturity, IDLE | Applies the change. Strategy, guardian and fee-recipient need **no acceptance** by the new principal | 1008 burn blocks | A mistyped strategy principal receives the next sweep (P3) |
| `accept-admin-change` (584) | the proposed admin, after maturity | Two-step admin hand-over | 1008 burn blocks | Admin succession |

- Fixed protocol constants: MAX-EPOCH 432, TIMELOCK 1008, WITHDRAWAL-DELAY 288 burn blocks; MAX-FEE 20%; deploy ceiling 80% (lines 28-32).
- There is no pause on withdrawals and no admin path that moves user funds or settled payouts. Both are good properties.

### deepstack-vault-v2-token

| Function | Who | Effect | Notes |
|---|---|---|---|
| `set-vault-contract` (28) | TOKEN-DEPLOYER, once | Permanent link to the vault | If the wrong vault is linked, both contracts must be redeployed |
| `mint-for-vault` / `burn-for-vault` (40/47) | contract-caller == linked vault | Mint/burn any holder's shares | Correctly uses contract-caller |
| `transfer` (54) | tx-sender == sender | Standard SIP-010 | Standard tx-sender phishing surface; wallets mitigate with post-conditions |

### deepstack-vault (v1, mainnet, paused, 0 TVL)

- All admin functions check `tx-sender == admin`: sweep-to-strategy, return-from-strategy, (un)pause deposits/strategy, queue/confirm (`deepstack-vault.clar:268-410`).
- The admin is still the hot key `SP23PF43…`. Timelock 39660 blocks; withdrawal delay 11330.

### deepstack-rebalance-receiver (mainnet)

| Function (line) | Who | Effect | Notes |
|---|---|---|---|
| `arm` (143) | CONTRACT-OWNER (immutable deployer = hot key) | Sets amount, min-dx and a 10-block TTL | No cap on the FlashStack fee (the fee is read live at line 178). Mitigated off-chain by `willSendLte(repayCap)` (`flash-rebalance-exec.ts:117,134`) |
| `disarm` (152) | owner | Clears the armed trade | n/a |
| `execute-stx-flash` (163) | contract-caller == FlashStack core AND tx-sender == owner | Swap, forward sBTC, repay | Repays to the **caller-supplied `core`** (line 206). Prior CLARITY_AUDIT #1, not fixed; the deployed bytecode is immutable. Not exploitable because of the caller gate |
| `rescue-stx` / `rescue-sbtc` (220/228) | owner | Moves any balance held | Balance is 0 |

## 3. Trust boundaries and external dependencies

```mermaid
flowchart LR
  subgraph Users
    U[Depositors / holders<br/>tx-sender, browser wallet]
    ANY[Anyone<br/>settle-overdue, confirm-*]
  end
  subgraph Signers["Admin: 2-of-3 native multisig SN1X3J... (testnet) / planned SM... (mainnet)"]
    K1[Key 1 HW wallet<br/>NOT YET PROVEN, R18-2]
    K2[Key 2 HW wallet<br/>NOT YET PROVEN]
    K3[Key 3 offline recovery<br/>holder TO BE RE-DECIDED]
  end
  subgraph VPS["VPS (agent host)"]
    AG[DeepStack agent<br/>hot key SP23PF43... = guardian<br/>.env once held the 24-word phrase, N1/ds-7ba.24]
    SK[Strategy key<br/>dedicated wallet, location MISSING EVIDENCE]
  end
  subgraph Build["Build / deploy machine"]
    CLI[vault-v2-cli deploy/initialize<br/>signs with STACKS_PRIVATE_KEY]
    MSB[multisig build/broadcast]
  end
  subgraph OnChain["Stacks contracts (DeepStack)"]
    V2[deepstack-vault-v2<br/>TESTNET ONLY]
    T2[deepstack-vault-v2-token]
    V1[deepstack-vault v1<br/>mainnet, paused, admin = hot key]
    RCV[deepstack-rebalance-receiver<br/>mainnet, owner = hot key]
  end
  subgraph External["Third-party protocols"]
    FS[FlashStack stx-core SP20XD46...<br/>admin: fee 1-1000 bps, pause, whitelist]
    XYK[Bitflow XYK core + sBTC-STX pool]
    DLMM[Bitflow DLMM core / router]
    SBTC[sBTC token SM3VDX...]
    ORA[Off-chain prices: CoinGecko, DefiLlama]
    HIRO[Hiro API: reads + broadcast]
  end
  U -->|deposit / request / claim| V2
  ANY -->|settle-overdue / confirm| V2
  V2 -->|mint/burn, contract-caller gate| T2
  K1 & K2 & K3 -.sign.-> MSB -->|sweep, queue, unpause| V2
  CLI -->|deploy, link, initialize: DEPLOYER powers| V2
  V2 -->|sweep STX| SK
  SK -->|return / recover| V2
  AG -->|pause-only| V2
  AG -->|arm + flash-loan| FS --> RCV --> XYK
  RCV --> SBTC
  AG -->|LP, swaps, recenter| DLMM
  AG -->|swaps| XYK
  ORA --> AG
  HIRO --> AG
  AG -.admin, old key.-> V1
```

The boundaries, one at a time:

- **v2 contract (no external calls).**
  - v2 calls only its own token, as a static `.deepstack-vault-v2-token` reference. It has no traits, no oracle, no DEX calls, and never calls `stx-get-balance` (`vault-v2.clar:77-79`).
  - Its only trust edges are human or key principals: admin, strategy, guardian, DEPLOYER.
  - The strategy edge is the dominant risk: custodial capital and a self-reported return (D5, D11).
- **Receiver.**
  - Hard-codes FlashStack core, Bitflow `xyk-core-v-1-2`, `xyk-pool-sbtc-stx-v-1-1`, `sbtc-token`, `token-stx-v-1-2` (`receiver.clar:118,178-201`).
  - It trusts that the FlashStack core calls back outside `as-contract`: checked, `flashstack-stx-core:142`.
  - The FlashStack admin can change the fee (≤ 10%), pause, and un-whitelist the receiver.
- **FlashStack ownership.** FlashStack is a sister project ("built alongside", README). Whether its admin key is the same owner, and how it is held: **MISSING EVIDENCE**.
- **Oracles.** None on chain.
  - The off-chain agent uses CoinGecko (`src/m1/safety.ts:36`) and DefiLlama (`src/m1/dlmm-recenter-exec.ts:139,146`).
  - The receiver's `min-dx` depends on a fresh off-chain `get-dx` quote.
  - None of this affects v2 pricing.
- **Multisig signers.** Testnet: three raw env keys on one machine. Mainnet: hardware-wallet signing unproven (R18-2), and the key-3 holder is undecided (`VAULT_V2_DESIGN.md:56-59`).
- **Deposit site.** Its code is not in this repo, so its transaction construction (deny-mode post-conditions) was not reviewed here: **MISSING EVIDENCE**. Testnet txids in `VAULT_V2_TESTNET.md` show deny mode was used.

## 4. v2 review at HEAD by threat class

Already closed in prior reviews and re-checked at HEAD: C1, H1-H3, M1, L1-L5, D1-D14, V2-2. The code matches the D12/D13/D14 fixes:

- D12: `settle` lines 459-462.
- D14: 332-338.
- D13: 365, 452, 591-595.
- V2-2: `check-queue` line 508.

### NEW findings (not in prior review files)

**N1. CONFIRMED (contract behaviour), POTENTIAL in exploitability.** Medium before any outside deposit, Low while owner-only. A `recover-from-strategy` can be sandwiched.

- **Cause.** `recover-from-strategy` (404-415) can be called at **any** IDLE time, not only after a write-off. It raises A in one step, and IDLE deposits and IDLE withdrawal requests price immediately (221, 288).
- **Where D12 stops short.** The D12 pause is set only by `settle-overdue` (462). A normal `return-from-strategy` with a partial return leaves deposits open. Even after a write-off, `unpause-deposits` is immediate and untimelocked (494).
- **The attack.** An observer who sees the strategy's `recover` tx in the mempool can:
  1. deposit just before it lands;
  2. request a withdrawal just after, with the payout locked at the higher price;
  3. claim after 288 blocks.
- **Probe P1.**
  - Setup: alice 100 STX; sweep 50; return 25 (a partial unwind); mallory deposits 150; strategy recovers 25; mallory exits.
  - Result: **mallory +16.666666 STX, alice's position 83.33 instead of 100**.
- **Limits.** The size is bounded by max-tvl. It cannot be done atomically with a flash loan, because of the 288-block delay. It needs capital for about 2 days.
- **Fix options:**
  - require `deposits-paused` inside `recover-from-strategy` (or have it set the pause);
  - or restrict recovery to epochs that were written off;
  - plus an operational rule: never partially return and then recover while deposits are open;
  - and timelock `unpause-deposits` after a write-off until the recovery is booked.

**N2. CONFIRMED, Low.** Strategy, guardian and fee-recipient changes take effect without the new principal accepting.

- `confirm-strategy` (574) can be called by anyone once the change matures. The next `sweep` (373) then sends STX to the new principal.
- **Probe P3**: a typo principal received the 10 STX sweep.
- Mitigation that exists: the 7-day public timelock, and the signer must type the last 6 characters (N4 fix).
- Suggested: a two-step accept for the strategy (only the strategy receives funds), or a 1-uSTX sweep rehearsal before any real sweep after a change.

**N3. POTENTIAL, High if it happens (deployment process).** The DEPLOYER key can front-run `initialize` on mainnet.

- Between `deploy` and `initialize`, whoever holds the DEPLOYER key can call `initialize` first (189) with their own admin and strategy. Everything that follows is then theirs.
- The tooling makes this plausible:
  - `vault-v2-cli.ts deploy` signs with `STACKS_PRIVATE_KEY` (the agent hot key on the VPS or local `.env`).
  - `initialize` is a separate command (190).
  - The deployer is the hot key whose 24-word phrase was exposed (N1 in review-38-41, rotation not yet run).
- **Insecure default in the same tool**: `initialize` with no arguments sets admin, guardian and fee-recipient to the **deployer hot key** (`vault-v2-cli.ts:191`). A mainnet `initialize --yes-mainnet` typed without arguments would install a single hot-key admin. Undoing that takes a 7-day timelocked admin change.
- The same window applies to `set-vault-contract` (token :28) in the gap between the token and vault deploys.
- Fix:
  - deploy v2 from a fresh, never-exposed key (not the old phrase, and not the agent key);
  - run deploy, link and initialize back-to-back, and verify `get-state` / `get-vault-contract` before announcing;
  - make the mainnet `initialize` require all four principals explicitly, and refuse when admin == deployer or admin is not an SM… multisig.

**N4. CONFIRMED, Low (operational).** The key rotation does not cover contract roles bound to the old key.

- `m1:rotate-key` moves balances only. `rotate-key-cli.ts` has no v1 admin or receiver handling.
- After rotation, the exposed old key still:
  - is **admin of mainnet v1** (it could unpause v1 deposits and bait users; `deepstack-vault.clar:323`);
  - is the immutable **owner of the receiver**, which FlashStack still whitelists.
- Funds at risk today: none (both hold 0).
- Suggested:
  - queue the v1 admin change to the new key or the multisig, or publicly mark v1 dead;
  - ask the FlashStack admin to `remove-approved-receiver`;
  - redeploy the receiver if the flash route returns.

**N5. POTENTIAL, Info.** Overflow in settlement after an extreme PPS collapse.

- `settle` multiplies `wd × (a0+VA)` and `dep × (s2+VS)` (441, 446). `request-withdrawal` multiplies `shares × (A+1)` (138). A uint128 overflow aborts the tx.
- Getting there needs PPS to fall by about 1e11× (for example A → about 1 uSTX with supply intact) and then large new deposits. The drawdown block, the sweep cap and the timelocked resume make that practically unreachable.
- If it ever happened, `return-from-strategy` and `settle-overdue` would both abort, and the vault would deadlock in DEPLOYED (H1 again).
- The "max values" test (`vault-v2.test.ts:446`) covers only the fee path, not every product, as the re-review asked.
- Suggested: a test with supply much larger than assets, or a hard `MIN-PPS` guard that pauses deposits.

**N6. CONFIRMED, Info.** dsSTX2 sent directly to the vault principal is stranded (P4).

- No path returns it, but it has no accounting effect: the claims are map-based.
- STX sent directly to the vault is likewise unrecoverable (no excess sweep). That is the price of the donation-proof ledger. Disclose it.

**N7. CONFIRMED, Info.** `settle-overdue` can front-run the strategy's late return (P2).

- Once overdue, anyone can force the write-off branch. The strategy's `return-from-strategy` then aborts with u311, and deposits stay paused until the multisig acts.
- The economic outcome is unchanged (D14 plus recover), so this is griefing only. Combined with N1, the recovery should happen while deposits are still paused.

### Threat-class checklist (v2)

| Class | Assessment |
|---|---|
| Access control | tx-sender checks for admin, strategy and guardian are consistent with a native multisig (`VAULT_V2_DESIGN.md` §2). A contract-principal admin would need contract-caller. Token mint/burn use contract-caller (good). Issues: N2, N3. Phishing via tx-sender: mitigated for signers by the allow-list (`vault-v2-multisig-cli.ts:58-77`), but `sign` does not assert that `tx.chainId` matches the configured network (the network is implied by the MS_VAULT SP/ST prefix) and does not bound the fee (it only displays it) |
| Upgradeability | None, as expected for Clarity. Migration means a new contract plus voluntary exit (v1 → v2 wind-down done 2026-10-10). Exit is always available: withdrawals are never paused, and the worst case is ≤ MAX-EPOCH plus 288 blocks. v3 needs the same exit-and-redeposit path |
| Asset accounting | Internal ledger; invariant `A + pending + ring = vault-stx + capital` is fuzzed (`vault-v2.test.ts:464-470`) and holds on testnet (114.630224 = balance). Settlement liquidity: `wd-stx ≤ a0` is provable from floor division. Sound |
| Rounding/precision | Floors favour the vault; claim dust stays ring-fenced or escrowed (conservative). HWM rounds up (438). Fee formula exact (prior model). OK |
| Share inflation / first depositor | VA=1, VS=1000 with 9-dp shares, and no balance reads, so donations cannot move the price. Mitigated |
| Reentrancy | Not applicable in the EVM sense: no traits and no callbacks. The receiver's callback is gated and atomic |
| External calls / traits | v2: none. Receiver: hard-coded principals, no trait injection (the trait is used only as `impl-trait`) |
| Oracle/price manipulation | v2 has no price input. The receiver depends on an off-chain quote for min-dx, a bounded loss for the operator only |
| Flash-loan surfaces | v2 cannot be flash-attacked: the ledger is not balance-based, and the 288-block exit delay rules out atomic arbitrage of N1. The receiver is owner-initiated only |
| Pause/emergency/recovery | Guardian pause-only; unpause admin-only; write-off path; drawdown block. Gaps: no forced return from the strategy (custodial by design, v3 motivation); unpause is untimelocked (N1) |
| Ownership transfer | Two-step admin with timelock (good). Strategy, guardian and fee-recipient one-step (N2) |
| Insecure defaults | Before `initialize`, every role = DEPLOYER (65-68), but nothing works without `initialize` (good). Tooling default admin = deployer (N3). `max-tvl` queue has no bound (513); harmless |

## 5. Security testing maturity

- **Clarinet / vitest, 6 files, 127 tests at HEAD (all pass on a scratch copy):**

  | File | Tests | Covers |
  |---|---|---|
  | `vault-v2.test.ts` | 32 `it` blocks, including 5 seeded-invariant seeds | v2 |
  | `vault-v2-preinit.test.ts` | 1 | v2 before `initialize` |
  | `audit-vault.test.ts` | 25 | v1 findings, plus a seeded sequence fuzz |
  | `deepstack-vault.test.ts` | 35 | v1 |
  | `deepstack-vault-token.test.ts` | 11 | v1 token |
  | `deepstack-rebalance-receiver.test.ts` | 14 | receiver, against mainnet Bitflow/sBTC sources from `.cache/requirements` |

- **Kinds of test:** unit, adversarial regression (FINDING/FIXED pairs), and an LCG-seeded random sequence with invariants (`vault-v2.test.ts:460-519`; 5 seeds × 70 steps).
  - There is **no property-based or coverage-guided fuzzing** (no Rendezvous or fast-check).
  - The 3 actors are fixed, and donations are excluded ("no donations here", line 466).
  - The fuzz model has the admin unpause right after every write-off (op 4), yet it never checks fairness between holders. That is exactly why N1 is not caught: the invariants are about solvency, not value transfer.
- **Prior reviewer probes:** `.beads/review/vault-audit/review-v2-probes.test.ts`, plus exact-integer Python models (`v2model.py`, `v2model_d12_d13.py`).
- **Static analysis:**
  - No Clarity linter or analyzer is configured. `clarinet check` is not run in CI; the contracts are compiled implicitly by the vitest environment (`.github/workflows/ci.yml` contract-test job: `npm test`).
  - CodeQL (JS/TS only) and `npm audit` run (`security.yml`).
  - The v1 audit cites a manual "clarity-audit skill" checklist (`docs/CLARITY_AUDIT_VAULT.md:3-5`).
- **Formal verification:** none.
- **Third-party audit:** none professional. The README says so (`README.md:151-156`), and the October reviewer has since joined as a co-founder.
- **Bug bounty:** none.
- **Vulnerability disclosure policy:** **no SECURITY.md** and no security contact anywhere in the repo or docs.
- **Mutation testing:** the v1 audit mentions one manual mutation test. There is none for v2.

## 6. Mainnet vs testnet, and deployment reproducibility

- **Deployment plans.** Only `clarinet/deployments/default.simnet-plan.yaml` exists. There are no testnet or mainnet Clarinet plans; deploys go through the bespoke CLI (`vault-v2-cli.ts:146-187`), which reads the source from the **working tree** with no git-cleanliness check, no commit pin and no source hash recorded.
  - Verification today is the manual diff done in this report: the v2 testnet vault is identical to HEAD.
- **Source differences.** The testnet token is rewritten at deploy time (trait line), so the **mainnet token text has never been deployed or tested on a live network**. Only simnet has run it, with the real trait from requirements.
- **Network selection.**
  - `STACKS_NETWORK` comes from the env (`wallet.ts:34-40`). `--testnet` loads `.env.testnet` first, and the first value wins (`wallet.ts:28`), but **it never asserts the resolved network is testnet**.
  - Mainnet broadcasts require `--yes-mainnet` (`vault-v2-cli.ts:97-100`; multisig `:244`).
  - There is no chain-id check against the node (`/v2/info`) and no check that the contract address prefix matches the network.
  - The multisig `sign` prints the chainId (`:157`) but does not enforce it.
- **Post-conditions.** `vault-v2-cli.ts` uses **Allow mode for every call** (`:122`), including the strategy's `return` and `recover` on mainnet; only deploys and the link use Deny. The multisig path is deny-only with an exact sweep post-condition (fixed under R18-3).
- **Docs.**
  - `docs/VAULT_MAINNET_DEPLOY.md`, `docs/CLARITY_AUDIT_VAULT.md` and `docs/VAULT_DISCLOSURE.md` are all **v1-only**: 0 mentions of v2 or dsSTX2 (ds-xcr.12, still open).
  - There is no v2 mainnet runbook.
- **Roles, testnet vs mainnet plan:**

  | Role | Testnet | Mainnet plan |
  |---|---|---|
  | Admin | multisig `SN1X3J…` from three raw test keys | SM… with 2 hardware wallets and an offline key; unproven (R18-2) |
  | Guardian and fee-recipient | single test key | guardian = hot key |
  | Strategy | `ST1M6DDC…` test key | dedicated wallet (who holds it, and where: MISSING EVIDENCE) |
  | Deployer | `ST2ZBFNY…` test key | not decided; see N3 |

## 7. Pre-mainnet security checklist for v2 (specific to this codebase)

1. **Keys**
   - Run the rotation (ds-7ba.24) first.
   - Deploy v2 from a **fresh** deployer key, never derived from the old phrase and not the agent key (N3).
   - Confirm that no multisig key, OWNER_WITHDRAW_ADDRESSES entry or strategy key comes from the old phrase (I2).
   - Re-decide the key-3 holder: outside the team, documented privately.
2. **Hardware-wallet signing** of a SIP-027 non-sequential 2-of-3 must be proven end to end on testnet with the real devices (R18-2 gate), including `sweep` with the deny post-condition and `accept-admin-change`.
3. **Deploy sequence**
   - Pin a git commit and refuse a dirty tree.
   - Record the sha256 of each deployed source, then diff `/v2/contracts/source` against the pinned commit.
   - Deploy the token, then the vault, then link, then initialize **immediately**, with all four principals explicit. Admin must be the SM… multisig, the strategy a dedicated wallet, admin ≠ deployer.
   - Check `get-state` and `get-vault-contract` before any deposit (N3).
   - Add a chain-id assertion (`/v2/info` network_id) to `vault-v2-cli.ts` and the multisig `sign`.
4. **Mainnet token text.** The `impl-trait` against `SM1793…sip-010-trait-ft-standard-v-1-1` has never been deployed live. Do a dry-run deploy check (simnet with requirements) of the exact bytes being broadcast.
5. **Fix or constrain N1** before any non-owner capital:
   - gate `recover-from-strategy` on deposits-paused or on a written-off epoch;
   - timelock or condition `unpause-deposits` after a write-off;
   - add a fuzz invariant on value transfer between holders (no actor's value rises from another actor's action except fees), not only solvency.
6. **Strategy acceptance** (N2): a two-step accept, or a mandatory 1-uSTX sweep rehearsal after any strategy change.
7. **Strategy custody.**
   - State where the strategy key lives (if on the VPS, the blast radius is up to 50% of A per epoch).
   - Its transactions should use deny mode with exact post-conditions; the CLI uses Allow today (`vault-v2-cli.ts:122`).
8. **Parameters at launch.**
   - max-tvl 500 STX and max-deploy 50% (hard-coded defaults 70-72) are appropriate for the pilot.
   - Keep the fee at 10%.
   - Document MAX-EPOCH, TIMELOCK and WITHDRAWAL-DELAY in burn blocks in the v2 disclosure.
9. **Retire v1 cleanly** (N4): move the admin off the old key, or mark v1 dead on chain and in the docs. Ask FlashStack to de-whitelist the old receiver if the route stays paused.
10. **Docs** (ds-xcr.12): write a v2 disclosure, a v2 mainnet runbook and a v2 audit doc. Update `VAULT_MAINNET_DEPLOY.md` and `CLARITY_AUDIT_VAULT.md`, or mark them v1.
11. **Process**
    - Add SECURITY.md with a contact and a disclosure policy.
    - Add `clarinet check` to CI.
    - Add an overflow test where supply is much larger than assets (N5).
    - Commission an outside review before any outside deposit (`VAULT_V2_DESIGN.md:310`; ds-xcr.15), and a professional audit before v3.
12. **Deposit site.** Review its transaction construction (deny mode, exact post-conditions for deposit, claim and cancel) against the mainnet contract id. It is not in this repo.
13. **Mainnet lifecycle proof** (design §9 step 5): one gain and one loss round trip with owner capital, txids recorded, before any announcement.

---

### Evidence artefacts (scratchpad, not in the repo)

- On-chain sources: `scratchpad/onchain/*.clar`. FlashStack core source: `scratchpad/ext/flashstack-stx-core.clar`.
- Read-only scripts: `scratchpad/scripts/src.py`, `ro.mjs`, `ro2.mjs`.
- New probes P1-P4: `scratchpad/run/clarinet/tests/zz-probe-new.test.ts` (4/4 pass, on a copy of the repo's clarinet dir).
