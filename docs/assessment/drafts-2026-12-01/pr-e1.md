## Why

The README's promise is that every number can be checked. Several docs had drifted from the code and the chain. Some were stale since the pilot, and some described things that changed in October and November. This PR brings them back in line and adds a checklist, `docs/CLAIMS.md`, that maps each public claim to the code or transaction that backs it.

No behaviour change to the agent. The only code change is in the legacy PoC spike (`npm run spike`), which no live path uses.

## Change

**README and pilot write-up**
- **Kill switch:** it no longer says "Everything, instantly". It's checked at the start of every cycle and again before every broadcast, so it stops the next transaction, not one already sent.
- **Failure streak stop:** the manual-reset stop covers the DLMM and flash paths. For the whole agent, 5 failed cycles in a row freeze trading until a cycle succeeds.
- **Venues:** the HODLMM row says no position has been open since 24 Nov 2026. Telemetry `dlmmValueY` has been 0 since then. **Please adjust if a re-add is planned.**
- `PILOT_RESULTS.md` uptime section: "the one real incident" → the four in Lessons Learned (three inside the window, one just after).

**FLASH_REBALANCE.md**
- The intro and closing now match the October pause.
- The 2026-07-18 loan is presented as an integration proof, not as customer demand. The doc's own October section already says own-capital loans are activity, not usage.

**Stale technical docs**
- `agent-cli.ts` header: there is no interactive per-transaction confirmation (it waits for each transaction with `waitForTx`).
- `IMPLEMENTATION_NOTES.md`: the "15 tests" was the M1 count, and `--max-trades` is a lifetime cap, not per run.
- `VENUE_PLAN.md`, `VENUE_VETTING.md` and the whitepaper roadmap: HODLMM has been in use since Aug 2026. The Keepers first-party limit applies to the strategy layer, not the pools.
- `PILOT_DEPLOY.md`: signing key rather than seed phrase; the November rotation is recorded; the pre-pilot open issues are marked as a record.
- `watch.sh` usage lists every command.

**v1 vault docs**
- `CLARITY_AUDIT_VAULT.md`: a status note (deployed 2026-10-05, wound down, deprecated), and the verdict framed as the developer's self-review.
- The withdrawal line now matches the contract. There is no pause switch, but `request-withdrawal` is rejected while capital is swept to the strategy.
- `VAULT_MAINNET_DEPLOY.md`: the runbook's transaction record is filled from the chain, 14 transactions, including the one claim aborted with `ERR-NOT-YET-CLAIMABLE`. It also says what the lifecycle never exercised: the gain, fee and loss paths.
- The contract files are untouched (byte-identity with what's deployed).

**Spike**
- `src/index.ts` now prices only Bitflow XYK pools (`isXykPool` in `src/pool.ts`), so a stableswap is skipped instead of mispriced. It used to print 1 sBTC = 0.618 pBTC.

**New `docs/CLAIMS.md`**
- Each README and dashboard claim, where to check it, and whether it holds today.
- I re-counted the pilot's transactions on chain: 60 sent in the window, 44 succeeded, 16 aborted. That matches the published figures.

## Not changed

- **README "AI … never less":** already true since C6 (`ai/tune.ts`: slippage `min`, band `max`, non-finite output ignored, with tests).
- **README layout and roadmap:** already current.
- **`PILOT_DEPLOY` blast-radius figure:** already removed.
- **`install.sh` unit name:** already correct.
- **The `--max-trades` comment in the service file:** consistent with the code.
- **The dashboard and its pilot-uptime line:** those are in #122 (D4). This PR merges cleanly with it.

## Tests

- Typecheck clean, 547 pass / 0 fail. That includes the new `isXykPool` test: the XYK pools are accepted; the stableswap the spike used to misprice and a DLMM pool are refused.
- `npm run spike` against live data now prices `xyk-pool-sbtc-stx-v-1-1`.
- `bash -n deploy/watch.sh` is clean.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
