# Vault v3: the vault owns the position (design note, draft)

Status: DRAFT for discussion, 2026-10-19; research update 2026-11-05 (sections 2, 6 and 9);
proposed additions 2026-12-02 (section 11); v2 protections mapped 2026-12-06 (section 12), review R132-1 to R132-5 added 2026-12-21
(sections 5 and 12).
Nothing here is built. v3 is the step required before any outside deposit. Agreed 2026-11-05:
v2 stays a testnet reference and is not deployed to mainnet (section 8); decisions in section 10.

## 1. Why v3

In v2 the admin sweeps up to 50% of assets to a strategy wallet, which runs the strategy and
returns STX at the end of an epoch. The contract bounds the damage (deploy cap, 432-block
epoch deadline, write-off, drawdown block) but cannot force the return. That is custodial in
practice, which the independent review called out and which v2's own disclosure states.

Steer-style vaults work the other way round: the deposits never leave the vault contract. The
operator can only tell the vault to move its liquidity, and the contract checks every
instruction. v3 adopts that model for one Bitflow HODLMM pool.

## 2. Verified feasibility

Checked against the live mainnet contract sources (read from the Hiro API) on 2026-10-19:

- `SP1PFR4V…dlmm-core-v-1-1` `add-liquidity` takes `caller` as `tx-sender`, transfers the
  x and y tokens from `caller` to the pool, and mints the bin's LP shares to `caller`.
  `withdraw-liquidity` sends the tokens back to `caller` and burns `caller`'s shares. There is
  no check that `caller` is a standard principal.
- So a vault contract that calls the core (directly, or through
  `SM1FKXG…dlmm-liquidity-router-v-1-2`) from its own context becomes the owner of the bins.
  Only it can withdraw them.
- `withdraw-liquidity` only checks that the pool is a known pool, not that it is enabled,
  so withdrawals keep working if Bitflow disables a pool. `add-liquidity` and the swaps
  require an enabled pool.
- The core's admins control its verified-pool list, pool status and fees, and can **migrate a
  pool to a new core** after a cooldown (default two weeks, minimum one week, enforced in the
  core). After a migration the old core rejects withdrawals for that pool, so v3 must not
  hard-code the core address: it has to follow the pool's current core, with the vault's own
  timelock shorter than Bitflow's minimum migration cooldown. These are third-party
  dependencies v3 inherits (section 7).

**Clarity version (checked 2026-11-05).** Clarity 4 replaced `as-contract` with `as-contract?`,
which takes explicit asset allowances (`with-ft`, `with-stx`) and aborts the call if the
contract's own assets move beyond them. Mainnet has been in epoch 4.0 since burn block 960,230
(PoX-5 active, read from `/v2/pox` on 2026-11-05), which brought Clarity 6 under SIP-044; the
repo's simulator (clarinet-sdk 3.24) includes epoch 4.0. Both are confirmed in practice by step
1 of section 8. v3 should use it: every call
the vault makes as itself allows only the fixed sBTC and USDCx amounts for that step, so the
language, not only our own checks, stops the vault's assets going anywhere else. Confirm the
exact allowance syntax and Clarity version at build time.

**Proven 2026-11-05 (step 1, one bin):** in simnet against mainnet state, a contract added
liquidity to the live pool as itself, the pool minted the shares to the contract, and the
contract withdrew them back to itself; a stranger could not. The pool requires principals of the
current network (`is-standard`), which a mainnet contract principal satisfies; withdrawals need
non-zero minimums; and the contract's withdraw needs `as-contract?` allowances for its own
`pool-token` shares and its `pool-token-id` holder tag as well as the tokens. Details and
results: `proofs/v3-own-bin/README.md`.

Not yet verified: the runtime cost of a multi-bin add and withdraw from inside another
contract (the next part of step 1).

## 3. Shape

- **One pool per vault:** sBTC/USDCx (`dlmm-pool-sbtc-usdcx-v-1-bps-10`). The pool and both
  token contracts are fixed at deploy time.
- **Two-asset deposits, in kind.** A depositor adds sBTC and USDCx in the vault's current
  ratio of the two tokens and receives shares pro rata. Withdrawals are pro rata in kind: the
  depositor's share of the idle balances plus their share of every bin, withdrawn by the
  contract. This needs no price at all, which removes the main manipulation risk of pricing
  shares from a pool that can be moved within a block.
- **Withdrawals are never blocked by the operator.** No epoch is needed. The position is
  always in the contract, so a holder can always take their share. Pause stops deposits and
  rebalances, never withdrawals.
- **Fee (decided 2026-11-05):** 10% of the trading fees the position earns, taken in kind when
  the vault withdraws bins (at a rebalance or a holder's withdrawal). Fees inside a bin are
  measured at that bin's own fixed price, as `src/m1/dlmm-fees.ts` already does off chain, so
  the fee needs no price feed. No management fee, no deposit or withdrawal fee. A hard maximum
  in the contract (20%); an increase only through the admin timelock, a decrease at once; 0%
  while only the owners' capital is in the vault. This matches how concentrated-liquidity
  managers charge (Gamma about 10% of fees; Arrakis a manager-set share of fees with a
  timelocked increase; Charm a small share of fees). Unlike a high-water-mark fee, it is
  charged even when the position trails simply holding; the disclosure says so.

## 4. The operator's only power: `rebalance`

The keeper (the DeepStack agent) can call one function: withdraw some or all bins, then add
liquidity over a new range. The contract enforces:

| Check | Purpose |
|---|---|
| Pool and tokens are the fixed ones | Funds can only go into this pool |
| New range is centred within a few bins of the active bin, half-width between set bounds | No deliberately out-of-range or absurd positions |
| Per-bin minimum shares on add and minimum amounts on withdraw | Slippage limits |
| Cooldown between rebalances and a cap per day | Limits loss from rebalancing too often, deliberately or by a bug |
| Active-bin price within a set distance of an external reference, if one is available on chain | Refuses to rebalance into a manipulated price |
| Nothing leaves to any address except the pool or a withdrawing holder | The operator cannot take funds |

The worst a compromised keeper can then do is rebalance badly within those limits. That is a
bounded cost, not a loss of principal. The guardian can pause rebalances at once.

## 5. Roles

As in v2: a 2-of-3 native multisig admin (now proven on testnet), a pause-only guardian and a
keeper. Changing the keeper, the bounds or the fee goes through the same timelock. There is
no admin path that moves user funds.

Every role check uses `contract-caller`, never `tx-sender` (review R77-1). With `tx-sender`, a
role holder who calls any third-party contract could be made to act as admin or keeper through
it without knowing.

**Replacing the admin** (proposed 2026-12-21, not yet agreed): the same timelock, then the new
admin, also a native multisig, calls an accept function, as for the keeper (section 12, W-02).
The W-03 role checks run when the change is queued and again when it lands. The alternative is
an admin fixed for the life of the contract, which is simpler but leaves no way to replace a
lost or compromised signer set short of a new vault.

## 6. Hard problems to solve before building

1. **First depositor and donation attacks** on in-kind share pricing. The v2 virtual-offset
   approach likely carries over, but it must be adapted for two assets.
2. **Bin dust and rounding** when a holder withdraws a share of many bins. Make sure the
   rounding is always against the withdrawer and that no bin can be stranded.
3. **Runtime cost:** the maximum number of bins a single withdraw can touch inside one
   transaction bounds the maximum range width.
4. **Reference price:** see section 9. Two on-chain sources exist; the proposal is to require
   both to agree before any rebalance.
5. **The pool's own risks:** Bitflow can change verified pools and fees, disable pools and
   migrate them to a new core (section 2). Bitflow runs an Immunefi bug bounty that refers to
   completed audits, but no published audit report for the DLMM core was found on
   2026-10-19 or again on 2026-11-05 (only community reviews of the swap router). The audit
   status must be confirmed with Bitflow and disclosed.
6. **Fee bookkeeping:** the fee (section 3) needs, per bin, the value put in at that bin's
   price, increased on every add and reduced pro rata on every withdrawal, so that only the
   growth is charged. It must round against the fee, never against holders.
7. **Testing venue:** HODLMM does not appear to exist on testnet, so testing has to use
   simnet with the mainnet contract sources, then a tiny mainnet proof.

## 7. Dependencies and disclosure

v3 trusts the Bitflow DLMM core and pool contracts and their admin. The disclosure must say
so plainly, alongside the professional audit status of v3 itself.

## 8. Plan

1. Prove the core pattern in simnet against the mainnet Bitflow sources (a minimal contract
   that adds and withdraws one bin as itself).
2. A tiny mainnet proof with the owner's own funds: the contract adds, rebalances and
   withdraws.
3. Full design review (the original reviewer is now a co-founder, so an outside reviewer as
   well), then test-first Clarity, as for v2.
4. Professional audit before any outside deposit.

**v2 (agreed 2026-11-05):** v2 is fully exercised on testnet
(docs/VAULT_V2_TESTNET.md) but custodial in practice, which v3 removes. Deploying it to mainnet
with the owner's own capital would add little evidence beyond the live agent and would split
effort. Proposal: keep v2 as the tested reference and carry its parts into v3 (share accounting
with a virtual offset, the high-water-mark fee logic if a price is available, the 2-of-3
multisig admin, timelocks, the pause-only guardian). The open v2 fixes from the 2026-11
assessment (#59, #60) are merged for the record or closed, rather than deployed.

## 9. Reference price on Stacks (measured 2026-11-05)

| Source | What it is | Measured | Trust |
|---|---|---|---|
| DIA (`SP1G48FZ…dia-oracle`, `get-value`) | Push oracle: an updater writes prices on chain | BTC/USD updated 7 minutes before the read, within 0.1% of CoinGecko. Its sBTC/USD key read about 5% above BTC/USD, so it is not used | One updater key (`get-oracle-updater`) |
| Pyth (`SP3R4F6C…pyth-oracle-v3`, `pyth-storage-v3`) | Pull oracle: a caller submits a price update signed by Pyth, verified on chain | Stored BTC/USD was about 8 months old: nobody keeps it fresh. A rebalance would carry its own fresh signed update | Pyth's signer set; the keeper fetches the update but cannot forge it |

**Proposal:** a rebalance must (a) include a fresh Pyth BTC/USD update verified in the same
transaction, (b) read DIA BTC/USD no older than a set limit, (c) find the two within a set
distance of each other, and (d) find the pool's active-bin price within a set distance of them.
If any part fails, the rebalance is refused. Withdrawals never depend on a price.

Assumptions to state in the disclosure: sBTC is valued as BTC and USDCx as USD (both pegs),
and the oracle operators are trusted for the rebalance check only.

To measure in step 1 of section 8: the cost of verifying a Pyth update inside the rebalance
call, and whether `pyth-oracle-v3` accepts the current update format.

The fee does not use this price (section 3).

## 10. Decisions for the founders

1. Deposits: **agreed 2026-11-05**: in kind, both tokens, in the vault's current ratio (needs no
   price). The site can offer a swap helper for users who hold only one token; the contract
   accepts only the two tokens.
2. Fee: **decided 2026-11-05**: 10% of trading fees earned, no other fees (section 3).
3. Maximum range width: **agreed provisionally 2026-11-05**: at most ±50 bins, to be lowered if
   step 1 of section 8 shows a holder's withdrawal (which touches every bin) costs too much.
4. Zest for idle reserve: **agreed 2026-11-05**: a later version, to keep the first audited
   version small.
5. v2: **agreed 2026-11-05**: not deployed to mainnet (section 8).
6. Proposed 2026-12-02, not yet agreed: the additions in section 11.
7. Proposed 2026-12-06, not yet agreed: carrying the v2 protections into v3 as set out in
   section 12.

## 11. Proposed additions (2026-12-02, for the founders, not yet agreed)

These come from reviewing how other curated liquidity vaults present themselves to
depositors, and from integration faults found while testing against an external venue.

1. **Return reporting rule.** The vault page and any public figure show, for a stated period:
   (a) the return against simply holding the deposited tokens, and (b) the return in USD,
   both net of the fee and of impermanent loss, never annualised from less than 30 days and
   never compounded. Incentives, if any, are a separate line and never folded into the
   headline return. Reason: a one-month figure compounded to a year turns a 3% month into
   about 42%, and a figure that omits the loss from holding the volatile token flatters a
   vault. Incentive programmes are also time-limited, so v3's case must hold without them.
2. **The disclosure states plainly:** the exact fee, the single pool and the fact that funds
   never go anywhere else, who runs the keeper and what it can and cannot do (section 4), how
   returns are calculated (item 1), the Bitflow dependencies (section 7) and the audit status.
   These are the points depositors most often cannot find in comparable products.
3. **Balance reconciliation in the keeper.** Before every rebalance, the keeper compares its
   own view of the vault's balances and bins with what the chain reports and refuses to act on
   any difference above a small tolerance. Reason: integrations fail quietly. Testing against
   an external venue on 2026-12-02 found a client library scaling a token with the wrong
   number of decimals and order-status codes read wrongly, neither of which raised an error.
   DeepStack had the same class of fault in August (a silent read failure, fixed in 860ae66).
4. **A strategy that does not depend on frequent rebalancing.** An internal backtest of the
   sBTC/USDCx position (2026-11-12, two years of 4-hour BTC prices; the script is not yet in
   this repo) found that recentering on every range exit lost heavily, mostly by locking in
   impermanent loss on each exit, and a re-run found that never recentering beat every width
   tested. The bounded `rebalance` (section 4) should be used rarely, and the cooldown and
   daily cap set with that result in mind. The backtest script should be committed before this
   item is relied on.

Not proposed: batched deposit and withdrawal epochs. Some vaults settle requests in batches
because their shares are priced from positions the operator moves. v3 withdraws in kind and
needs no price (section 3), so there is nothing to front-run on exit.

## 12. v2 protections carried into v3 (2026-12-06, for the founders, not yet agreed)

The v2 fixes in #59 (W-01, W-02, W-03, N5) and #60 (roadmap C10) were closed rather than
deployed, because v2 is not going to mainnet (section 8). Each one protects against something
v3 could also get wrong, so each is mapped here. Requested in the review of section 11.

| v2 finding | What went wrong in v2 | In v3 |
|---|---|---|
| W-01 recovery sandwich | After a write-off, someone could buy shares cheaply just before a recovery and take part of money that holders had lost | Designed away (below) |
| W-02 two-step strategy change | A typo address queued as the strategy would have received the next sweep | Keeper change is two-step: queued through the timelock, then accepted by the new keeper |
| W-03 role separation | `initialize` accepted the deployer as admin or strategy, and one principal in several roles | Same checks at `initialize`, when a role change is queued and when it lands |
| N5 supply bound | After a price collapse of more than 10,000x a deposit was accepted, and the next settlement overflowed | A floor on assets per share, and overflow tests |
| C10 deploy bar | The deploy tool defaulted roles to the deployer and did not pin what it deployed | The same pinned plan, deploy and verify procedure, plus `initialize` protection and signing preconditions |

**W-01 is designed away.** In v3 the deposits never leave the vault (section 1), so there is
no sweep, no epoch return, no write-off and no recovery, which is the path the attack used.
The rule it protected still applies, and its tests carry over: a new depositor must never gain
from value that was in the vault before they joined, or that a holder lost before they joined.
For in-kind deposits this belongs with the first-depositor and donation work (section 6,
item 1). In v3 the action that moves value is the rebalance, and its protection against being
sandwiched is the reference-price check in sections 4 and 9 (a fresh Pyth update, a DIA age
limit, and the active bin within a set distance of both): that is the real v3 counterpart of
W-01.

**W-02: two-step keeper change.** The admin queues a new keeper through the timelock; after
the timelock the new keeper calls an accept function, and only then does the role move. While
a change is queued but not accepted, rebalances are refused (fail closed) and withdrawals are
unaffected. A typo address can then never act as keeper; at worst rebalancing stops until the
admin queues a correct address. A compromised keeper still cannot take funds (section 4), so
the main gain is that the keeper is always a principal that has shown it controls its key.

**W-03: role separation.** `initialize` refuses an admin or keeper equal to the deployer and
any principal holding two of admin, keeper and guardian. The same check runs when a role change
is queued and again when it lands. As in the v2 deploy tool, on mainnet the admin must be a
native multisig and must not be the agent's hot wallet.

**N5: supply bound.** v3 shares are a pro-rata claim on two tokens and every bin, so the
products in a withdrawal (shares times each balance) must stay within Clarity's 128-bit range.
Deposits are refused once the assets per share, in either token, fall below a fixed fraction of
the launch value (v2 used one ten-thousandth). The exact floor is set with the virtual offset
(section 6, item 1), and fuzz tests must cover extreme collapses and donations.

**C10: deploy bar.** The v3 deploy tool keeps every rule of the v2 one:

- each command needs exactly one network flag, which must match the node's reported network;
- roles are given explicitly and never default to the deployer;
- the plan is built from a clean tree at a stated commit, with a sha256 of every source;
- mainnet needs `--yes-mainnet` and the plan's own sha;
- verify checks the on-chain source hashes and roles against the plan;
- Deny-mode post-conditions on every call where the amounts are known in advance;
- the multisig signer refuses a wrong chain id or an unusually high fee;
- `initialize` succeeds only once and only when called by the deployer (`contract-caller`), so
  nobody can front-run it with their own roles if deploy and initialize are separate
  transactions (DSA-16); the tool checks the roles on chain before the address is announced;
- signing preconditions before mainnet (DSA-19): the 2-of-3 admin signing proven on hardware
  wallets, not only on testnet software keys, and the holder of the third key decided (roadmap
  C15).

Two items v2 left one-step: guardian and fee-recipient changes. For v3 the proposal is to make
the fee-recipient change two-step as well, since it decides where fee tokens go. The guardian
can only pause, so a one-step change through the timelock is enough.
