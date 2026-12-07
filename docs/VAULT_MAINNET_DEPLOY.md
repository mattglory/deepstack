# AUM vault — mainnet deployment runbook (Phase 1)

Deploys `contracts/deepstack-vault-token.clar` and `contracts/deepstack-vault.clar` to
mainnet and seeds the vault with DeepStack's own capital first — no third-party deposits
in this phase. Every broadcast is irreversible (Clarity has no in-place upgrade and no
undeploy); this is not a dry-run-able action past step 3.

**Status before this runbook is run:** both contracts exist only in this repo and on
Clarinet's simnet (60/60 tests passing, `clarinet check` clean, CI green as of commit
`4dd2d67`). Nothing below has been broadcast yet.

> **Status (updated 2026-12): run, then wound down.** Both contracts were deployed on
> 2026-10-05 and used only with DeepStack's own capital. After the independent review of
> 2026-10-07, deposits were paused on 2026-10-08 and the remaining capital was withdrawn by
> 2026-10-10. The vault holds no STX and v1 is deprecated. The full transaction record is in
> [Record: what ran on mainnet](#record-what-ran-on-mainnet) at the end of this runbook.

## 0. Preconditions — confirmed, not assumed

- Operator wallet `SP23PF43T06AH0BA2XD7XYKH16GECH242S238WK60` (the same wallet the pilot
  agent already trades from — "same wallet" was the deliberate Phase 1 choice, see
  `reports/DeepStack AUM vault architecture.md`) holds **~192.7 STX free, 0 locked**
  (checked live via the Hiro API on 2026-10-05 — reverify immediately before running step
  2, balances move).
- Neither `deepstack-vault` nor `deepstack-vault-token` exists at that address yet
  (confirmed via `/v2/contracts/interface` — both return "No contract interface data
  found"). This is a clean first deploy, not a redeploy.
- The SIP-010 trait dependency `SM1793C4R5PZ4NS4VQ4WMP7SKKYVH8JZEWSZ9HCCR.sip-010-trait-ft-standard-v-1-1`
  the token contract implements already exists live on mainnet (confirmed).
- Local `.env` already has `STACKS_NETWORK=mainnet` and `STACKS_PRIVATE_KEY` set to this
  same operator wallet — `npm run m1:vault` runs from this machine, no VPS SSH step needed
  for this particular action (unlike the `.env` edits blocked earlier this project for the
  live pilot agent).
- **Deploy fee was re-checked and bumped before this runbook was written.** The project's
  only prior deploy (the 7.8KB receiver contract) paid 150,000 µSTX and succeeded, but
  `deepstack-vault.clar` is ~22KB (~2.8x larger) and the current mainnet transfer-fee
  market (~13 µSTX/byte as of 2026-10-05) extrapolates to ~0.29 STX for a transaction this
  size. `src/m1/vault-cli.ts`'s `DEPLOY_FEE` is now `500,000` µSTX (0.5 STX) for both
  deploys — real margin above both figures, trivial against a ~190 STX balance, not worth
  risking a stuck deploy to save a fraction of a STX.

## 1. Deploy the token (first — the vault hardcodes a reference to it)

```bash
npm run m1:vault -- status            # sanity check: confirms "no contract" for both, confirms wallet address
npm run m1:vault -- deploy-token --yes-mainnet
```

Waits for confirmation (up to 4 minutes, polls every 6s). Must print `status: success`.
If it doesn't: stop, do not run step 2, read the error.

## 2. Deploy the vault

```bash
npm run m1:vault -- deploy-vault --yes-mainnet
```

Same wait/verify pattern. The vault's `.deepstack-vault-token` references resolve
automatically since both contracts deploy under the same principal — this only works
because step 1 already landed.

## 3. Link — one-time, cannot be redone

```bash
npm run m1:vault -- link --yes-mainnet
```

Calls the token's `set-vault-contract`, pointing it at the vault just deployed. This is
gated to fire exactly once (`ERR-VAULT-ALREADY-SET` on a second attempt) — if this
broadcasts successfully to the wrong vault address for any reason, the only fix is a full
redeploy of both contracts under a fresh pair of names. Re-run `npm run m1:vault -- status`
immediately after and confirm it now reads real values instead of "contracts may not be
deployed yet."

## 4. Verify the constants actually deployed, on-chain, before trusting them

`status` doesn't currently print the two delay constants (they're compile-time constants,
not data-vars — there's no getter). Confirm them directly against the deployed source
before relying on anything in `docs/VAULT_DISCLOSURE.md`:

```bash
curl -s "https://api.mainnet.hiro.so/v2/contracts/source/SP23PF43T06AH0BA2XD7XYKH16GECH242S238WK60/deepstack-vault" \
  | grep -o 'WITHDRAWAL-DELAY-BLOCKS u[0-9]*\|TIMELOCK-DELAY-BLOCKS u[0-9]*'
```

Expect `WITHDRAWAL-DELAY-BLOCKS u11330` and `TIMELOCK-DELAY-BLOCKS u39660` (7 days / 2
days at current ~15.25 sec/block cadence — see
`reports/DeepStack vault timelock duration.md`). If this doesn't match what's in the repo
at deploy time, something was deployed from a stale checkout — stop and investigate before
any deposit.

## 5. Seed deposit — DeepStack's own capital, not yet open to anyone else

**Set to 100 STX per explicit confirmation (2026-10-05)** — above this runbook's original
20 STX recommendation. Re-verified live right before writing this: the operator wallet
still holds ~192.7 STX free, 0 locked (unchanged since the first check). 100 STX commits
roughly **half** the wallet's current free balance to a contract with no third-party
audit yet — flagging that explicitly, not re-arguing it, since the number was a direct
instruction. What's unchanged from the original reasoning: still well under the 500 STX
`max-tvl` cap, and still clear of the `MIN-FIRST-DEPOSIT` floor (1 STX) with no rounding
risk in the virtual-share-offset math at this size.

```bash
npm run m1:vault -- deposit 100 --yes-mainnet
npm run m1:vault -- status            # confirm vault balance: 100 STX, shares outstanding: 100,000,000 (1:1 first deposit)
```

**This step moves real capital into a new, unaudited-by-a-third-party contract. Confirm
the amount before running it — it is not bundled into steps 1-4 and should not be run on
autopilot.**

## 6. First full lifecycle proof (do this before telling anyone this vault exists)

The disclosure doc and the architecture report both treat an unexercised code path as
unproven. Before this vault is mentioned anywhere public:

```bash
npm run m1:vault -- sweep-to-strategy 70 --yes-mainnet     # moves 70 of the 100 STX to the operator wallet for the DLMM strategy
# ... run the existing strategy for real (e.g. one real DLMM recenter cycle) ...
npm run m1:vault -- return-from-strategy <actual-result> --yes-mainnet   # whatever actually comes back, honestly
npm run m1:vault -- status            # confirm cumulative-realized-pnl and high-water-mark moved as expected
```

Then prove a withdrawal end-to-end: request a small withdrawal, wait out the real 2-day
delay (do not shortcut this by testing on a fork — the point is proving the *mainnet*
delay actually behaves as designed), claim it, confirm the STX lands back in the wallet
and the shares burn.

## 7. Publish, only after step 6 is real and clean

- Commit confirmation: this runbook itself, with the real txids filled in, becomes the
  record (do not publish txids with any grant dollar figures nearby — see CLAUDE.md).
- `docs/VAULT_DISCLOSURE.md` is already written for depositors; it needs no changes to go
  live unless step 6 surfaces something it doesn't already disclose.
- Still **not** open to third-party deposits at the end of this runbook — that's a
  separate, later decision (Phase 2), made after this Phase 1 lifecycle has run clean on
  DeepStack's own capital for some real stretch of time, not immediately after step 6.

---

## Open issues to settle before step 5

- **Seed amount confirmed at 100 STX** (2026-10-05) — roughly half the operator wallet's
  current free STX, see §5. If the live balance has moved materially by the time step 5
  actually runs, reverify before broadcasting.
- **No third party has reviewed this contract.** `docs/CLARITY_AUDIT_VAULT.md` is a
  manual, structured self-review (same format as the already-live receiver contract's
  audit), not a paid third-party audit — Phase 1 is explicitly scoped to proceed without
  one, self-funded capital only, per the architecture report's phasing.
- **The timelock/withdrawal delays cannot be changed if they turn out wrong** — short of a
  full redeploy and fund migration. Step 4's verification exists specifically to catch a
  stale-deploy mismatch before any capital is at risk, not after.

---

## Record: what ran on mainnet

Read from the chain (Hiro API, `SP23PF43T06AH0BA2XD7XYKH16GECH242S238WK60.deepstack-vault` and
`.deepstack-vault-token`), 2026-12-01. Amounts are in STX. Every transaction was sent by the
operator wallet; no third party ever deposited.

| Time (UTC) | Call | Amount | Result | Txid |
|---|---|---|---|---|
| 2026-10-05 01:48 | deploy `deepstack-vault-token` | | success | `0xa722a00100b7288c3529c1575b2fa628e41450c9f8e2639cd3874caf8876fbd2` |
| 2026-10-05 01:48 | deploy `deepstack-vault` | | success | `0xf39eba1b1fbbd08319aa47553a0653bfc524eb2039e935c6d5a6b69961b27f7c` |
| 2026-10-05 01:48 | token `set-vault-contract` | | success | `0x852efa41257bdcb13935f27ed3169c6da212756d09734f4571519fa0c42bdd58` |
| 2026-10-05 01:48 | `deposit` | 100 | success | `0xe7eacba47152e8636e83def9add31348f049aa88487a93da6e13f7d24c87164a` |
| 2026-10-05 09:14 | `sweep-to-strategy` | 70 | success | `0x793832a6dda97174322b2a9c488c91f44951dbe628ead8d174cc6ab1ea0d1440` |
| 2026-10-05 09:58 | `return-from-strategy` | 70 | success | `0x1f0c6d7ce2d11ef1600065f7086da46c1f47ebca2d6bf4965ceb8e6c0b4442c7` |
| 2026-10-05 09:58 | `request-withdrawal` (shares) | 10 | success | `0x39cdc3eda45251c4c05acd45b1d903eef8480cd3587e9aa45ad745fbe1e41239` |
| 2026-10-07 00:51 | `sweep-to-strategy` | 90 | success | `0xdf2afc11ecf0915acc6fe138f6244eeb7ffd1f8d75748c72ef8f4876d9368b99` |
| 2026-10-07 09:20 | `claim-withdrawal` #0 | | success | `0x581eb576cf52ac47d18f8ad4a5883261a66b8b29dc316b0886c5bc8fe568ccfe` |
| 2026-10-08 08:49 | `pause-deposits` | | success | `0xc3a8c435754c260cd663058779eb9d420236ee71af4e871ee9f9ebb909317f8d` |
| 2026-10-08 19:27 | `return-from-strategy` | 90 | success | `0x67e67bac55f63d7a16a794e3111e6a7e43f5794e744a4a2903f943bfa8c2c601` |
| 2026-10-08 19:27 | `request-withdrawal` (shares) | 90 | success | `0x988f06d313d6b99b4dc9a4aff06668dc623a09335fc821af4c57f5c75724ff52` |
| 2026-10-08 19:45 | `claim-withdrawal` #1 | | aborted (by the contract) | `0x51645c4d0fccc0310e444fbaa1a6c5e570b968498740f4aa015ef7225bb37459` |
| 2026-10-10 04:34 | `claim-withdrawal` #1 | | success | `0x9a1b1c0549e36e602d0a5c910b45cdd0562c0ed653f00be7535a57977039656b` |

What this lifecycle did and did not show:
- Deposit, sweep, return, delayed withdrawal and claim all worked on mainnet. The aborted
  claim on 2026-10-08 was sent before the withdrawal delay had passed and was refused by the
  contract (`err u111`, `ERR-NOT-YET-CLAIMABLE`), as designed; the same claim succeeded on 2026-10-10.
- Both strategy tranches came back at exactly the amount swept, so the gain, fee and loss
  paths (performance fee, high-water mark, a loss reducing share price) were never exercised
  on mainnet.
- `get-deposits-paused` returns `true` and the vault's STX balance is 0 as of 2026-12-01.
