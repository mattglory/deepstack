# Verification log

Append-only. Each entry records what was run, against what, and the result. Commit SHAs are on the named branch unless stated otherwise.

**What does and doesn't count:**
- Evidence that needs server access, a webhook, a funded testnet wallet or a founder's action is recorded as **PENDING**, with the reason.
- Nothing here is a claim about the VPS: every server-side item stays UNKNOWN until the supervised review (A6).

## 2026-11-03

### Baseline revalidation
| Check | Command / source | Result |
|---|---|---|
| Upstream changes since the assessment | `git fetch --all`; `git log 690c5b0..origin/main` | None: `main` = `690c5b0` |
| Lead's GitHub permission | `gh api repos/mattglory/deepstack --jq .permissions` | `pull` only (no push/admin) |
| Beads: findings → remediation | Export + script: every `ds-asm.N` has ≥ 1 blocking `ds-rmp` item | 33/33 mapped; 0 unmapped |
| Beads: gate wiring | Blockers per gate | G1 1, G2 2, G3 13, G4 5, G5 6, G6 7, G7 4, G8 4 (matches `PRODUCTION-READINESS.md` §5) |
| Beads: older issues | ds-7ba.19/.21/.23/.24/.25, ds-xcr.12/.15 | All still open; none closed |
| Beads: cycles | `bd dep cycles` | None (2026-11-03, after creation) |
| CI check names on `main` | `gh api …/commits/690c5b0/check-runs` | `test`, `contract-test`, `Dependency audit`, `CodeQL`, all success |

### A1: key backup gate (`sec/a1-key-backup-gate` @ `ae48970`)
| Check | Result |
|---|---|
| `npm test` | 315/315 (309 + 6 new) |
| `tsc --noEmit` | Clean |
| gpg 2.4.4 end to end (throwaway custodian keys, fixed non-secret test vector; script `.beads/review/assessment-2026-11-03/a1-e2e.mts`) | 2 recipient packets; each custodian alone recovers `ST3YZ0BP…02FR` (the expected address); a keyring with neither key fails (exit 2); plaintext absent from the file |
| Gate logic | Before attestation: blocked ("no verification by one of the recipients recorded"); after: no problems |
| **PENDING** | Testnet rehearsal of `new → verify → attest → plan → move → switch` with the real custodian keys (needs Matt and the custodian keys) |

### A2: rotation verifier (local, `.beads/review/assessment-2026-11-03/verify-rotation.py`)
| Check | Result |
|---|---|
| Baseline on `SP23PF43…WK60` | FAIL drained, as expected (rotation not run): 49.966468 STX, XYK LP 13,972,867, DLMM shares 1,309,000,937, sBTC 140 sats, USDCx 64.026003 |
| **PENDING** | Run after Matt's rotation with OLD NEW `--gist` |

### A3: CODEOWNERS (`sec/a3-codeowners` @ `521aad9`)
| Check | Result |
|---|---|
| Branch protection API | **Not applied**: needs repo admin (Matt). Payload in ACCESS-AND-DECISIONS §4 |
| **PENDING** | `gh api …/branches/main/protection` shows the rules; a direct push is refused |

### A4: wallet watcher (`sec/a4-wallet-watcher` @ `e96d84b`, `ffcd655`)
| Check | Result |
|---|---|
| `npm test` (re-run by the lead in the worktree) | 345/345 (36 new) |
| `tsc --noEmit` | Clean |
| Code review | Every asset movement checked by recipient, including inside allowlisted calls (`watcher.ts:152-166`, test "allowlisted call that moves funds to a stranger is still CRITICAL"); allowlist entries cite their sources |
| Live dry run, mainnet agent wallet | First run baselined the 50 newest of 303 txs at height 9399809 (would-be CRITICAL 11, HIGH 1, INFO 42); second run 0 alerts; replay from height 9335000 gave 16 INFO, 0 false CRITICAL |
| Live dry run, testnet `ST2ZBF…W5A` | 43 txs baselined; second run 0 alerts |
| **PENDING** | Webhook delivery (`--test-alert`) to both founders; controlled testnet transfer to a non-allowlisted address; owner-address confirmation for `SP111MN…EK0K` and `SP12AS8…9HQS` |

### A5: independent halt (`sec/a5-independent-halt` @ `135555d`)
| Check | Result |
|---|---|
| `halt.sh` against a temporary app dir | halt (creates KILL, 0644), idempotent halt, status, forced-command path (`SSH_ORIGINAL_COMMAND`) |
| Refusals | `rm KILL` and `halt; rm -rf /` both refused (exit 2); KILL still present |
| Generated access lines | `authorized_keys` line uses `restrict` + forced command; sudoers line passes `visudo -c` |
| Bug found and fixed before commit | `service_state` printed both `inactive` and `unknown` |
| **PENDING** | Install on the VPS; drill (halt → next cycle makes no broadcast → operator resumes), with times |

### A6: host review script (`sec/a6-host-review` @ `712f6aa`)
| Check | Result |
|---|---|
| Leak test (fake `.env` with marker values) | 0 markers in the output; names listed; seed-phrase detection reports YES for a 12-word value |
| **PENDING** | Supervised run on the VPS |

### A8: tracking backup (local `.beads/review/backup-tracking.sh`)
| Check | Result |
|---|---|
| Encrypt + restore round trip (throwaway recipient) | 152 issues restored (ds-asm 34, ds-rmp 66), plus `.beads/review` and `docs/assessment`; no plaintext in the archive; test archive deleted |
| **PENDING** | First real backup to the lead's key; a second storage location; a restore test from that copy |

### Pushes
- Branches `sec/a1-key-backup-gate`, `sec/a3-codeowners`, `sec/a5-independent-halt`, `sec/a6-host-review`, `sec/a7-change-management` and `sec/a4-wallet-watcher` were pushed to `unixwhisperer/deepstack` over SSH.
- HTTPS push and `gh repo sync` were refused: the token lacks `workflow` scope.
- **PR creation on `mattglory/deepstack` was blocked by session permissions.** Commands and bodies are in `.beads/review/assessment-2026-11-03/prs/`.

### Agent hardening (each re-run by the lead in its worktree)

| Branch @ commit | Result | Failing on `main` (recorded by the implementer) | Lead's review |
|---|---|---|---|
| `sec/c7-atomic-failclosed-state` @ `a90f506` | 326/0, tsc ok | 10 failstreak + 4 experiment/metrics tests | Fail-closed logic correct. Breaker file format unchanged since `3069f24` (2026-10-02), so the pre-deploy check is a formality |
| `sec/c4-pin-dlmm-tokens` @ `757790c` | 315/0, tsc ok | 4/6 (RPC-substituted token, wrong decimals) | Pins confirmed independently: call-read `get-pool-for-swap` on the sBTC/USDCx pool returns `dlmm-core-v-1-1`, `sbtc-token`, `usdcx`. Asset names match `key-rotation.ts` |
| `sec/c8-kill-and-network-guards-v2` @ `04a51a5` + `bcd6bee` | 345/0, tsc ok | Testnet gate tests, 3 mid-sequence KILL tests, `kill.test`, `rpc.test` | See below |
| `sec/c6-ai-one-directional` @ `3d264b9` | 316/0, tsc ok | 5/7 | Directions correct (lower slippage = tighter min-out; wider band = fewer swaps) |

**Merge test** (C7 + C4 + C6 + C8 on a throwaway branch):
- C8 conflicted with C4 on one import line in `agent-cli.ts`. The resolution is recorded in the C8-v2 PR body.
- **A semantic conflict was found:** C8 makes `network` a required gate input, so C7's breaker-gate tests passed *vacuously* when combined.
  - Fixed by stacking C8 on C7 and passing `network: "mainnet"` (`bcd6bee`).
  - **Mutation check:** making the loader fail open now fails 5 tests, including "a corrupt state file closes dlmmLiveGate".
  - Combined set: 358/0, tsc ok.
- The original `sec/c8-kill-and-network-guards` (`f48f8bf`) is superseded. A force-push or delete was refused by session permissions, so it remains on the fork, unused.
- Process slip, recorded for honesty: one review loop's `cd` into a non-existent worktree failed, so `git checkout` ran in the main checkout. No tracked changes were there; it was restored to `main` immediately, and the affected (c6) result was re-run correctly.

### v2 contract and deploy tool (re-run by the lead)

| Check | Result |
|---|---|
| `sec/c9-v2-contract-fixes` @ `c81ea5a` (tests only) on the old contract | **15 failed**, including P1, P3, fuzz value-transfer seeds 7 and 65537, and the W-03 initialize refusals |
| `sec/c10-v2-safe-deploy` @ `982c99c` (contains C9 `f066cb5`) | Root 326/0; tsc ok; Clarinet 150/150 (7 files) |
| Contract diff review | `recovery-open` set atomically with the write-off pause; cleared on unpause; required by recover. `roles-valid` at initialize, queue and accept. `accept-strategy-change` restricted to the proposed principal |
| Liveness check | No cancel for a queued change; re-queue overwrites (`check-queue` does not forbid it). Worst case: a 7-day sweep stall, withdrawals unaffected. Recorded for review and audit |
| **PENDING** | Testnet redeploy from a fresh deployer key via the new runbook; outside audit; CLI end-to-end run |

### Pushes (continued)
- Pushed to the fork over SSH: `sec/a4-wallet-watcher`, `sec/c13-security-policy`, `sec/c7-…`, `sec/c4-…`, `sec/c6-…`, `sec/c8-…-v2`, `sec/c9-…`, `sec/c10-…`.
- **13 PRs staged** in `.beads/review/assessment-2026-11-03/prs/open-prs.sh`, in merge order. None opened (permissions).

## 2026-11-03 (execution 2: PRs opened with the lead's go-ahead)

### PRs on `mattglory/deepstack`

| PR | Item |
|---|---|
| #48 | A1 |
| #49 | A3 |
| #50 | A5 |
| #51 | A6 |
| #52 | A7 |
| #53 | A4 |
| #54 | C13 |
| #55 | C7 |
| #56 | C4 |
| #57 | C6 |
| #58 | C8-v2 (after #55) |
| #59 | C9 |
| #60 | C10 (after #59) |
| #61 | B6 |
| #62 | B1 |
| #63 | B4 (after #55–#58) |

- **CI:** every PR green (`gh pr checks`): 5/5 each; #61 6/6 including the new Secret scan.
- **Reviews:** none yet (`reviewDecision` empty). Nothing merged.

### B6, CI hardening (#61)
- Actions pinned to the SHAs of their current majors.
- Read-only token by default.
- gitleaks 8.30.1, pinned by version and release digest `sha256:551f6fc8…`.
- **First history scan:** 1 finding: a false positive, the public USDCx principal at `dlmm-write.test.ts:112` in `9510e64`. Ignored by fingerprint.
- **Second scan:** flagged the ignore file's own comment, which quoted that line. Reworded, and fingerprint `17dc689` ignored.
- **Third scan:** pass (219 commits).
- A local pre-scan was not possible: the binary download was blocked by session permissions.

### B1, hardened deploy (#62): container test on the local `node:22` image, 0 failures

| Area | Result |
|---|---|
| Refusals | Short SHA; commit not on main; commit on main with no CI (`4eeb069`, no release built) |
| Deploys | Older commit with a logged CI skip; then `690c5b0` with the **real** GitHub check (`CI-OK (test, contract-test)`) |
| State | `.env`, journal, `KILL`, `metrics.json` byte-identical after deploy and after rollback; stale manifest entry removed |
| Permissions | Code `root:deepstack`; the agent cannot modify code but can write `journal/` and `dashboard/`; the build user cannot read `.env` |
| Runtime | tsx loads after `npm ci --ignore-scripts` |
| Rollback | Swaps current and previous; the deploy log records 3 lines |

### B4, testable agent loop (#63)
- 371/0; tsc clean. Re-run by the lead.
- **Production diff reviewed:** +12/−5 in `agent-cli.ts`. It exports `main` and adds a realpath-based entrypoint guard.
- **Entrypoint guard verified in a sandbox** (`docker --network none`, read-only, no `.env`):
  - the exact systemd command starts the agent (banner, then it stops at the missing key);
  - importing the module does not start it.
- **Mutation checks** (implementer): disabling the safety branch fails 2 tests; removing the C8 re-check fails 1.

### Integration base
- `sec/hardening-base` = main + #55 + #56 + #57 + #58, with the documented import resolution: 358/0.

### C1, C2, B5, C5 (#64–#67), each re-run by the lead

| PR / branch @ commit | Result | Failing on base (implementer, outputs in the scratchpad) |
|---|---|---|
| #64 `sec/c1-persist-risk-state` @ `75f2959` | 381/0, tsc ok | 5 of 6 new or flipped tests |
| #65 `sec/c2-failover-timeouts` @ `f18d865` | 390/0, tsc ok | All 8 failover tests; the risk-state alert test |
| #66 `sec/b5-dlmm-fault-harness` @ `3bd21f4` | 407/0, tsc ok | The target-cap bug test (`target must be >0 and ≤ 250`) |
| #67 `sec/c5-oracle-hardening` @ `2eac5c7` | 425/0, tsc ok | 15 new tests |

**Combinations:**
- C2 + C5 merge cleanly: 444/0, tsc ok. That merge is published as `sec/c2c5-base`, the base for C3.

**Lead's review notes:**
- **C1** `risk-state.ts`: missing file = fresh; unreadable = fail closed; atomic writes; the baseline follows recorded rotations.
- **C1 gap found by the lead, then fixed (`f18d865`, on #65):** state-corruption halts pinged the healthcheck "ok". They now ping "fail" and journal `risk-state-unreadable`. The test failed first.
- **C2** `broadcastSigned`: resends the same signed bytes; never re-signs; the duplicate case counts as success only when the endpoint knows our txid. Edge case (fails safe): a lost response followed by a different duplicate reason is journalled as a failure.
- **Bugs found and fixed:**
  - node rejections were treated as "sent" (C2);
  - a DLMM target above the max stranded withdrawn tokens (B5).

**Operator decisions raised in the PRs:**
- the persistent drawdown baseline (#64);
- the 45-minute watchdog (#65);
- `COINGECKO_API_KEY` must be set before deploying C5 (#67).

### B2 (#68) and C3 (#69)

**B2:** `ENV_REFERENCE.md` plus a test.
- The test passes on main (310/0) and against the C2+C5, A1 and C10 trees.
- **Mutation check:** deleting a row makes the test fail, naming the variable and file.
- **Gaps the check surfaced:** a bracket-quoted read the generator missed, and C5's computed-name reads. Both are now listed.

**C3** @ `d4f82da`, then merged forward to `265419e`: 459/0, tsc ok, re-run by the lead.
- 8 new tests fail on the base (implementer).
- **Lead's checks:**
  - The guarded-asset list is a static constant, so a runtime RPC cannot drop a guard.
  - The historical Deny abort `0x95b112e1…` was confirmed on chain: `abort_by_post_condition`, 2026-06-21, sent by the agent wallet (i.e. it predates this work).

### CodeQL alert on #67
- **Alert:** 1 high: `js/incomplete-url-substring-sanitization` at `src/m1/oracle.test.ts:56` (test code: a mock routed by URL substring).
- **Fix:** an exact parsed-hostname match (`77b9951`, `cc4ff10`), merged forward into `sec/c2c5-base` (`14a38a3`) and C3 (`265419e`). 425/0 and 459/0.
- **#67 after the fix:** CodeQL pass; all checks green.
- **#69 CodeQL alert:** 1 high: `js/incomplete-sanitization` at `src/m1/post-conditions.testkit.ts:36` (test helper; `replace` in a diagnostic message). Fixed with `replaceAll` (`ed46a16`); 459/0.
- **Status:** every other PR (#48–#68) is all-green.

## Session 3: 2026-11-04 (integration and re-verification)

**Baseline:**
- main is `4941e19` = #48 merged by Matt on 2026-11-03 22:55Z. `git diff ae48970 4941e19` is empty, so the merged tree is the reviewed one.
- Main CI: test, contract-test, Dependency audit and CodeQL all success. Locally: **315/0**.
- No other PR is merged, and none has a review or comment from Matt. Dependabot opened #70–#73 (not reviewed).
- Access is unchanged: `unixwhisperer` collaborator permission → 403 (pull only); `main` `protected=false`.
- The CodeQL comments on #67/#69 are outdated: the heads use `startsWith` / `replaceAll`, and CodeQL passes.

### Integration (scratch worktree, never pushed)

- Each PR #49–#69 merged alone onto `4941e19`: all pass, tsc ok (`scratchpad/per-pr-on-main.txt`).
- All 21 merged in the §1a order:
  - **2 conflicts not previously recorded:** #53 × #60 (`.gitignore`) and #56 × #58 (`agent-cli.ts` import line). Both are trivial.
  - Once #56 is in, #63 differs only in import order.
  - Resolved: **519/519, tsc ok, Clarinet 150/150**.
- With this session's 5 local fixes in place of their PR heads: **522/522, tsc ok** (`1cf1956`).
- **Containment map:**
  - #58 ⊃ #55;
  - #60 ⊃ #59;
  - #63 ⊃ #55–#58;
  - #64 ⊃ #63;
  - #65 ⊃ #64;
  - #66 ⊃ #63;
  - #67 ⊃ #66;
  - #69 ⊃ #55–#58, #63–#67.

### Independent re-review (fresh reviewers, not anchored on the author)

**#50 halt.**
- **Medium, confirmed by the lead:** a two-key `.pub` passes `ssh-keygen -l` (exit 0), and only line 1 gets `restrict,command=`. Reproduced with throwaway keys, since deleted.
- Lows: root writes into a halt-user-owned `.ssh`; a failed `visudo` still prints "installed"; the docs overstate the audit trail.
- **Fix `4e3d56b`:** of six test files, a single key, an RSA key and a commented file are accepted; two-key, option-carrying and private-key files are refused.
- **Holds:** no shell escape; `restrict`; sudo is argument-limited; no resume path; KILL survives restarts.

**#62 deploy.**
- **Medium, reproduced in `node:22`:**
  - the agent user plants `dashboard/index.html → /etc/victim`;
  - the old `install.sh` overwrites it as root and chowns it `root:deepstack`;
  - a pre-planted `journal → /etc` left **`/etc` owned by `deepstack`**.
- **Fix `2bce7a8`:** victim untouched; `index.html` a regular root-owned file; symlinked `journal` refused.
- **CI gate:** only GitHub Actions runs count, the latest run decides, and all 4 required checks are needed. Synthetic cases pass (another app's run, a newer failed re-run, a missing check), and the gate passes on the real main `4941e19`.
- **Open, Medium, for Matt:** activation is not atomic (files are replaced in place under the live service).
- The 8 deploy claims are verified with caveats (REVIEW-REQUESTS-2026-11-04.md).

**#59 v2.**
- W-01, W-02 and W-03 hold. The reviewer reproduced 15 new tests failing on `c81ea5a` and passing on the head (150/150).
- Lows: unpausing with STX still at the strategy; a stalled strategy change blocks sweeps (no cancel). Info: no event for the recovery window; `fee-recipient` not role-checked.

**#69 post-conditions.**
- XYK and DLMM swaps are Deny with complete sets; withdraw share cap checked on chain (`0x235e157e`); minimums use floor rounding.
- **Medium:** DLMM add/withdraw and flash are still Allow (the PR body says so; the title overclaims). Assets outside the static `WALLET_ASSETS` list are unguarded.
- **Live check (read-only Hiro, 2026-11-04):** every fungible token held is listed. Unguarded today: **288 DLMM `pool-token-id` NFTs** across two pools.
- Lows: no "pool sends ≥ Σmin" post-condition on withdraw; the manual `dlmm-recenter-cli` path is unchanged.

### Lead's own checks (§7)

**C1 loss limit (#64).**
- Holds: persisted; fails closed on corruption, a wrong pair or an unrelated wallet; follows recorded rotations.
- **R3-1 (Medium):** a missing file equals a fresh install, so a reset is silent (no log, journal entry or alert), and reset authorization is file access only.
- **Fix `8df4335`:** each new baseline is journalled (`drawdown-baseline-set`) and logged. The test fails on the old code. Limits are unchanged.

**C2 watchdog (#65).**
- Detect-and-block, not abort; tested.
- **R3-2 (Low):** `Number("45m")` is NaN, and a timer with NaN fired after **1 ms** (measured).
- **Fix `8df4335`:** values outside 60000..2147483647 refuse to start. The test fails on the old code.

**C5 oracle (#67).**
- Stale (20 min), one source down, and >2% disagreement each fail closed, each with a test.
- No latched state: recovery is the next cycle.
- **Gap (Info):** no explicit recovery test.

**B5 DLMM (#66).**
- 33 tests: aborts, restarts mid-sequence, a misconfigured target refused before the withdraw.
- Capping by `DLMM_MAX_TARGET_USD` leaves tokens loose in the wallet (owned, not stranded); documented.

**A4 watcher (#53).** The real CLI was driven against a local stand-in webhook:

| Case | Result |
|---|---|
| Endpoint OK | exit 0, "sent" |
| HTTP 500 | exit 1, "FAILED" |
| Hang 15 s | client timeout at 10 s, exit 1 |
| Secret path in output | 0 lines in every case |

- **R3-5 (Medium):** with no channel configured, exit 0 and heartbeat "ok", so a mistyped variable looks healthy.
- **Fix `3f11908`:** unhealthy, heartbeat `/fail`, alerts kept in the outbox, unless `WATCH_DRY_RUN=1`. The test fails before the fix. 346/0.
- Docs: the cron example no longer puts the webhook in argv; a systemd inline comment on `EnvironmentFile=` would have broken the unit.
- Retry/outbox, dedup, recovery notice and monitoring-failure alert are covered by named tests.
- **Not done:** real delivery to Slack (no webhook was available this session).

**A6 host review (#51).**
- Added: outbound connections and DNS, docker, `systemd-analyze security`, log readers, monitoring agents (`3e5c079`). Smoke-run in `ubuntu:24.04`.

**Not verified this session (no access):** anything on the VPS; real alert delivery; backup and restore; the halt drill; any deploy.

## 2026-11-05 (after Matt's 2026-11-04 email)

- origin/main = `bb4410d`. Merged since `4941e19`: #49, #54, #61, #70, #71 (2026-11-04 10:52Z); #74 `m1:sign-message`, #75 width (2026-11-05 13:51Z, self-merged, no review). All five checks green on `bb4410d` (test, contract-test, Secret scan, Dependency audit, CodeQL). `main` protected=false.
- #74 read: standard Stacks signed-message prefix, refuses empty/over-long/bare-hex, typed SIGN confirmation, self-verify. No defect found. Note: it signs with the hot key on the server, so whatever is signed must be read in full by Matt first.
- merge-tree vs `bb4410d`: every open PR clean except #53 (package.json scripts, with #74). Resolved locally on fix/r3-watcher `519e261`: tsc ok, 355/0.
- fix/r3-deploy `bb75b27`: REQUIRED_CHECKS adds "Secret scan"; gate against real `bb4410d` check runs: CI-OK (5 checks).
- Matt's custodian fingerprint received by email (`12DC 27CE 63BC 765A F8C0 797B 9DF2 1142 DB4F 63B8`), **unverified**.
- Matt wrote he was "deploying the latest main to the server now" (2026-11-04 12:23). #62 is not merged, so that used the old root install.sh path (DSA-03). Not observed; to confirm with Matt.

## 2026-11-10 (resync)

- origin/main = `636c40c`. Merged since `bb4410d`, all self-merged without review: #76 v3 design note (2026-11-05), #77 v3 own-bin proof and #78 DLMM basis fix (2026-11-06 05:10Z), #79 `m1:pool-watch` (07:34Z). New dependabot #80-#83. #50-#53, #55-#60, #62-#69 still open; no reviews.
- #78 reviewed. The units fix is correct. **R4-1:** the guard compares `dlmmBasis.t` to the previous sample, but the agent's recenter re-add writes `adjustBasisForRecenter(prev, …)`, which keeps `prev.t`. In the incident's own shape (withdraw in cycle N, re-add in N+1), the adjusted basis is still overwritten with a 50/50 guess. This was proven by a test that fails on `636c40c`. Fix on LOCAL branch `fix/r4-dlmm-basis-setat` `c6d30f2` (`dlmmBasisSetAt`): 323/323, tsc clean. Not pushed. Same units bug also in `markPilotStart` (one-time, noted only).
- merge-tree vs `636c40c`: #78 edits `src/m1/metrics.test.ts`, so #55 (C7) conflicts, as do #58, #63, #64, #65, #66, #67 and #69 stacked on it. #53 still conflicts on package.json (already resolved on fix/r3-watcher). All other open PRs are clean.
- #76, #77, #79 not yet reviewed.
- **Pushed (Hillary's go-ahead, 2026-11-10):** fast-forwards only, no force-push.
  - #50 `4e3d56b`, #51 `3e5c079`, #62 `bb75b27`.
  - #53 `a178bbd`: main merged in again, because #79 added a script (359/0).
  - New PR **#84** (R4-1, `c6d30f2`) and new PR **#85** (agent follow-up, after #69).
- **Reviews of #76, #77, #79:** see REVIEW-76-77-79-2026-11-10.md. Nothing moves funds.
  - Main points: R76-1, Hillary to confirm the "v2 not on mainnet" founder decision; R76-2, bound the age of the Pyth update the keeper submits; R77-1, v3 must authorize with `contract-caller`, not `tx-sender`.
  - Not posted to GitHub.
- **#55 stack brought onto main `636c40c`:** merges, not rebases, because force-push is blocked.
  - #55 `7bd9b65` (metrics.test.ts: kept both sides). The rest followed: #58 `557ebe4`, #63 `05112c2`, #64 `4f68ba3`, #65 `9c7cdf2`, #66 `c8af5e9`, #67 `6206bfc`, #69 `b2f0974`, #85 `a31b036`.
  - **Hidden break found:** #56 (C4) made `DlmmPool.pin` required, so main + #56 failed tsc in #79's `pool-watch-cli.ts`. Fixed on #56 `48e3a10`: the plain readers take `Pick<DlmmPool,"key"|"name">`; pinned paths unchanged.
  - **#68** failed its env-reference test on `POOL_WATCH_PATH` (from #79). Fixed at `d87e50f`.
  - Every branch: tsc clean, all tests pass (stack tip 474/0; stack + #68 475/0).
  - #50-#52, #57, #59, #60, #62 each merged with main: tsc clean, tests pass.
- **Secret scan, after merging main:** merging main brought #61's full-history gitleaks scan into the stack. It flagged two reviewed false positives.
  - The public USDCx principal in C4's pin table (`757790c` dlmm-read.ts:64). Ignored on #56 `066ea99`.
  - B4's throwaway harness key (`24e4c63` agent-cli.harness.ts:117). It derives to SP6Z13FP…/ST6Z13FP…, both checked unfunded with no history on 2026-11-10. Ignored on #63 `efbf238`.
  - Re-propagated: #64 `3d62a15`, #65 `e063280`, #66 `f4c4045`, #67 `6c8a514`, #69 `95cf4fd`, #85 `d119cc2`. All tsc clean and tests pass.

## 2026-11-12 (resync)

- origin/main = `58604c4`. Matt merged:
  - #84 (R4-1) on 11-10 13:16Z;
  - #86 (docs: rotated wallet) on 11-11;
  - #87 on 11-11 16:28Z, which carries #55 (C7) unchanged plus the `setDlmmBasis` conflict resolution. The resolution keeps both `dlmmBasisSetAt` and `writeMetrics`; checked correct. #55 shows MERGED.
- No PR comments from Matt since 11-10. `main` is still unprotected, and we still have pull-only access.
- **Agent key rotated 2026-11-11, verified on chain (Hiro API):**
  - Old `SP23PF43…`: DLMM withdraw `0x474eb243` (12:54Z, allow mode). Then four deny-mode transfers to `SP33TPST13VDWXV25YS08PDYJ383597BJJYHP4YV4` at 13:25Z: `0x3147e97e` (XYK LP), `0x881231e6` (sBTC), `0xe72d0d09` (USDCx), `0x1b454fa9` (49.257099 STX).
  - Old wallet now: 0 STX, no FT or pool-share balances. Only empty DLMM holder tags remain (280 + 8 pool-token-id NFTs).
  - New wallet: nonce 5. Six transactions, all to Bitflow (DLMM re-add, swaps, XYK add-liquidity, 13:35–14:37Z, allow mode). No transfers out; mempool empty.
- **Not verifiable from chain, still to get from Matt:**
  - A1 preconditions: written approval, the fingerprint call, `key-backup-verify` + attest before `move`, and the testnet rehearsal txids.
  - Whether the new key is independent of the exposed phrase (5 Nov email item 6).
  - Whether KILL was in place during the move.
  - Which commit is deployed (`/opt/deepstack/.deployed-commit`), and whether #87 is now deployed.
- Open PRs each merged with `58604c4`: no conflicts, tsc clean, all tests pass (#50–#53, #56–#60, #62–#69, #85; stack tip 475/0).

## 2026-11-16 (resync)

- origin/main = `cecf15f`. Matt self-merged:
  - #88 (dashboard);
  - #91 (XYK holds during a pending DLMM re-add; 2026-11-14/15 incident);
  - #92 (dashboard capital history);
  - #93 (install.sh EXIT trap after the 2026-11-15 deploy left dashboard/ root-owned, which froze telemetry about 10 h);
  - #94 (our two gitleaks false positives, added on main).
- Matt's new drafts for review: **#89** (DLMM extra pairs; built on our chain #56–#85; review commit `4bb8556`) and **#90** (capital-preservation design + trend-rule research). No PR comments.
- **Incident on chain, matches #91's account:**
  - 2026-11-14 22:21Z: DLMM withdraw. Then 4 rebalance swaps aborted `u2003`.
  - Through 11-15 08:15Z: repeated XYK add-liquidity, plus nine sBTC→STX swaps of about 360 STX each.
  - Re-add at 11-15 20:51Z.
  - After #91: the 11-16 recenter (withdraw 00:49Z, re-add 01:35Z) had no XYK trades in between.
  - The XYK adds after each re-add (7 on 11-16) match the old wallet's pattern (10-27: 8; 11-06: 5): leftovers going into XYK. This is not a new incident.
- **R91-1 (Medium):** the hold fails open. `loadPending` returns null for an existing but unparseable file, so the XYK step would trade the re-add's loose tokens again. Fix on LOCAL branch `fix/r5-xyk-hold-fail-closed` `73669da`: test red on `cecf15f`, 347/0, tsc clean. NOT pushed.
- **Merges with main `cecf15f`** (fast-forward, no force-push):
  - #62 `a3dcfcc`: install.sh kept as #62's hardened script, because #93's failure mode (test gate after copying as root) cannot happen there.
  - Stack `.gitleaksignore` set to main's copy (same fingerprints): #56 `6752842`, #63 `116d8b5`, #64 `6938cc7`, #65 `c58e758`, #66 `6731e18`, #67 `cdb0e88`, #69 `a513ba4`, #85 `795898d`.
  - All tsc clean, tests pass (tip 481/0). The other open PRs were already clean.
- Not reviewed yet: #89, #90, #88, #92.
- 2026-11-16 (later):
  - R91-1 pushed as **PR #95** (`73669da`).
  - Reviewed #89 and #90; see REVIEW-89-90-2026-11-16.md. Not posted.
  - **R89-1 (High):** with #89 + main, #91's XYK hold ignores extra pairs' pending re-adds. An STX/sBTC pair's loose tokens are the XYK pool's tokens. Proven by a probe on #89 merged with main.
  - #89 conflicts with main in 6 files.
  - **R90-1 (High, design):** the risk-off exit relies on the swap path that aborted 4 of 5 times in the 11-14 fall; the simulation assumes every exit completes.

## 2026-11-17 resync

- origin/main `04fd0fa`. Matt merged **#95** (R91-1, XYK hold fails closed) and **#56** (C4 pinned DLMM tokens) on 2026-11-16 at 15:33Z, with no comments. ds-rmp.3.18 closed.
- #58 conflicted with main in one import line in `src/m1/agent-cli.ts` (`pinMismatch` from #56 vs `isKilled` from C8). Resolved to keep both. Pushed as fast-forward `d9baef9`; tsc clean, 372/0.
- Every other open PR of ours merged with `04fd0fa` and run locally: tsc clean, 0 failures (stack tip #85 482/0).
- Nothing new on #89 or #90 (heads unchanged: `4bb8556` and `f219115`). Our reviews are still unposted.
- On chain: the agent wallet's last transaction was 2026-11-16 at 05:50Z (an XYK swap), with nothing in the mempool. The gist telemetry was `updated` 2026-11-17 at 06:07Z, so the agent is alive and holding, not stalled.

## 2026-11-17 (later)

- Posted the reviews as PR comments: #89 (R89-1 to R89-6), #90 (R90-1 to R90-7), #76, #77, #79 (issuecomments 6941619158, 6941619754, 6941620473, 6941621040, 6941621730). DSA and Beads IDs and LEGAL-BRIEFING were stripped before posting. R76-1 was posted neutrally ("we'll update #59/#60 once confirmed").
- Key rotation marked done on Hillary's confirmation; ds-asm.2 and ds-rmp.1.2 closed. A1 (backup and custody of the new key: ds-asm.1, ds-rmp.1.1) is still open.

## 2026-11-17: R76-1 accepted, v2 retired from the mainnet plan

- Hillary accepted the founders' decision that v2 is not deployed to mainnet (VAULT_V3_DESIGN_NOTE sections 8 and 10).
- GitHub:
  - #59 and #60 closed unmerged. Their closing comments (6941744504, 6941746083) list what v3 must carry over.
  - Confirmed on #76 (6941747668).
  - #58 stays open: it is the agent-side KILL check and mainnet gate, and it covers the DLMM part of DSA-26.
- Beads:
  - New ds-rmp.3.21 tracks the v3 carry-over of v2's protections.
  - Closed as superseded: ds-rmp.3.9, 3.10, 5.2, 5.3, 5.5, 7.2, 2.9, and ds-asm.15, 16, 17.
  - Retargeted to v3: ds-rmp.3.14 (auditor) and ds-asm.19 (signing).
  - ds-asm.26 annotated.

- 2026-11-17: Posted the #90 section 5 and price-input answers (30% sBTC start, asymmetric no-decision, independent second source, peg checks), replying to Matt's chat ask of 11-13.

## 2026-11-24 resync

- origin/main `884750c`. Matt merged our whole chain: #57, #58, #62–#67, #85, and #69 via his #98. He also merged #96, #99, #100 (install.sh LC_ALL=C), #102 (reservation shadow), #103 and #106.
- Our open PRs: #50, #51, #52, #53, #68.
- Reviewed and drafted, NOT posted: #97, #101 (and the merged #102), #104, #105. See docs/assessment/REVIEW-97-101-104-105-2026-11-24.md.
  - #97, #104 and #105, each merged with main: tsc clean, 495/514/496 tests, 0 failures.
  - Key findings:
    - R97-1: the halt must not block a risk-off switch.
    - R101-1: an over-claim zeroes only the XYK.
    - R104-1: one unverified close blocks risk-off for up to 60 days.
    - R105-1: mixed-tip reads (pin one tip per cycle).
    - R105-2: no working RPC failover.
- On chain, DLMM fees are 0.30 STX per router call and XYK fees 0.05 STX.
- The agent last traded 2026-11-21 at 13:42Z (recenter). Telemetry `updated` 2026-11-24 at 06:21Z: alive.
- A1: main has key-backup tooling (src/m1/key-backup.ts, KEY_BACKUP_RECIPIENT_FILES, at least 2 custodians, proof of offline recovery before a move). Whether the ceremony was run for the current key is unconfirmed.

## 2026-11-24: Beads closed after verifying on main 884750c

- Closed 31 items whose fixes are merged:
  - C1–C8: ds-rmp.3.1–3.8 and DSA-07, 08, 09, 10, 11, 12, 13, 25, 26, 27.
  - B1: ds-rmp.2.1, DSA-03, DSA-23, ds-7ba.23. Matt confirms the agent runs from the hardened deploy.
  - B4 and B5: ds-rmp.2.4, 2.5, DSA-14.
  - B6: ds-rmp.2.6, DSA-24. Verified on main: actions SHA-pinned, permissions blocks, gitleaks checksum-pinned over full history.
  - C13: ds-rmp.3.13. SECURITY.md on main; private vulnerability reporting enabled (checked via API).
  - Also ds-7ba.21, ds-7ba.24 and ds-rmp.3.20 (R90 design conditions met).
- C3 check: every src file from #69 is byte-identical on main. In agent-cli.ts, the only differences come from later PRs (#85, #102).
- New: ds-rmp.3.22 for the 11-24 review findings.
- Still open on purpose:
  - A1 (key backup ceremony unconfirmed).
  - A3: branch protection is still off (API: protected=false).
  - A4–A7 and B2: #50–#53 and #68 not merged.
  - R89-1 (#89 parked); the v3 items; governance, DR and legal.
- 2026-11-24 later: R101-1 fix pushed to fork/fix/r6-reservation-overclaim (31d479d). Posting the comments and `gh pr create` were blocked by the permission classifier, so they are left for Hillary. #50–#53 and #68 are clean against main.
- 2026-11-24: R105-1 fix pushed to fork/fix/r7-cycle-tip-reads (435a222). Pinned reads verified live against the indexer. PR not opened (classifier).
- 2026-11-24: comments posted on #97, #101, #104 and #105 (duplicates from a double run deleted). #110 closed as a duplicate of #107. PR #111 opened (R105-1).
- 2026-11-24 handoff: main 465996c (#105 merged). Handoff written to docs/assessment/HANDOFF-2026-11-24.md and appended to the ds-rmp and ds-asm epics.

## 2026-11-24 resync (09:45Z), work through the handoff list

- origin/main `cd97f79`: #107 and #97 merged. The deployed commit (telemetry) is `cd97f79`.
- Matt replied:
  - #101: all answers adopted (3913874). Stage 2 is next.
  - #104: R104-1 to R104-4 fixed (d04c472). He asks about the USDCx peg; we answer (b), as a median of the sources.
  - #111: approved, with R111-1 (STX locked) and R111-2 (silent DLMM reuse).
- (a) #111: R111-1 and R111-2 fixed in 42f87d3 (main merged first). 504/0, tsc clean. Live: pinned total = indexer total. Not merged or deployed yet, so there is nothing to watch.
- (b) Re-reviewed:
  - #97 merged as reviewed. Lows R97-2 to R97-4 open as notes.
  - #107 is identical to our fix.
  - #101 design is accurate. Note: code DEFAULT_TOLERANCE is 50 bps against the design's 10; fix in stage 2.
  - #104 fixes are good.
  - Replies drafted in scratchpad/comments/post-2.sh; Hillary to run it.
- Live: DLMM fully withdrawn at 08:20Z today (0x61c1108d3c). No pending re-add, so it is deliberate. Portfolio unchanged (~14.8k STX). About 0.0215 sBTC and 1,303 USDCx are loose with no claim, and the XYK step would absorb the sBTC once trading resumes (stage 2 not built). No XYK trade since. Ask Matt.
- (c) A1: no evidence on GitHub; Hillary to confirm.
- (d) A3: still protected=false, no rulesets.
- (e) #50–#53 and #68: no review activity since 11-10; all merge cleanly.
- (f) Fallback RPC: no repo evidence (it's server env); ask Matt.
- 2026-11-24 ~10:10Z: #111 merged (main a9c3ddd). Reviewed #112 (reservation stage 2): approve. With main merged, tsc clean, 508/0. R112-1 Medium: the 08:20Z attended DLMM withdraw left ~0.0215 sBTC unclaimed, and the XYK would absorb it once trading resumes. Owner claim: recommend a per-entry allocated marker, with a migration marking the 27 Oct deposits as dlmm. Peg: (b) as a median. Replies in scratchpad/comments/post-3.sh for Hillary to run.

## 2026-11-25 resync

- origin/main still `a9c3ddd` (#111). It is deployed (telemetry deployedCommit a9c3ddd).
- Matt: #104 peg changed to the median of the three sources (as suggested). New #113, on top of #112: owner claim (allocated marker, owner holds, auto-hold on wind-down, deploy order with KILL).
- Our 11-24 replies (post-3.sh) were never posted, since the scratchpad was wiped. Recreated as post-4.sh for #111, #104, #101, #112 and #113; copies in docs/assessment/drafts-2026-11-25/.
- Reviews:
  - #113: approve. R113-1 Medium (process): `allocate <txid> dlmm` frees the tokens to the XYK, so for a new deposit, open first while it is an owner claim, then allocate. R113-2 Low (duplicate path constant). R113-3 Low (validate hold asset keys).
  - #104: R104-6 Low (before live): with 2 readable sources the median is their average, so one wild source can block. The rule should be "≥2 sources each off in the same direction".
  - #112: approve. R112-1 addressed by #113.
  - Merged with main: #113 512/0 and #104 529/0; tsc clean.
- (a) #111 watch: 48 telemetry samples since 11-24 10:10Z, none missing (30-minute cadence), so there is no sign of failing cycles. The journal text needs a VPS check by Matt.
- Agent `safe=false` since 11-24 10:40Z with a steady portfolio, consistent with KILL engaged as advised. No transactions since the 11-24 08:20 withdraw.

## 2026-11-27 resync

- No activity from Matt since 11-24 10:16Z. origin/main is still `a9c3ddd` and deployed. #101, #104, #112 and #113 are open and unchanged. main protection is still 404 (none).
- post-4.sh has still not been run, so none of the 5 replies are posted. It now reads the drafts from docs/assessment/drafts-2026-11-25/, since the scratchpad was wiped again.
- (a) #111 watch: 134 samples from 11-24 10:10Z to 11-27 06:19Z. There are two single missed cycles (1 h gaps): 11-25 13:25→14:26Z and 11-26 12:39→13:40Z. The cause is unknown (failed cycle vs gist publish). Ask Matt to check the journal around those times for "Chain tip" or "not found".
- The agent was safe=false in 133 of 134 samples. Portfolio 14.6k–15.3k STX (price-driven), with DLMM value 0. No transactions since 0x61c1108d3c (11-24 08:20Z). Consistent with KILL.

## 2026-11-27 evening: Matt's reply (WhatsApp, 17:00)

- He says our reviews aren't on GitHub. Confirmed: #104, #112 and #113 have 0 reviews, because post-4.sh was never run. It also used `gh pr comment`, so it would not have approved anything. post-4.sh now uses `gh pr review --approve` for #112 and #113, and `--comment` for #104.
- #113: agrees with R113-1 (open first while it is an owner claim, allocate after, until stage 3).
- #104: will adopt R104-6 (block only when ≥2 sources are each >1% off, in the same direction).
- #111 gaps: both were failed cycles. 25 Nov 13:56 was `account read: HTTP 404` and 26 Nov 13:09 was `Chain tip not found` (XYK pool read), 2 of about 152 cycles, both failed closed. He'll add one retry with a fresh tip. r111.md is updated with this.
- KILL stays on until #112 and #113 are deployed.
- A3 done: main is protected (verified via API: protected=true, 5 checks, enforcement everyone; 0 approvals pending #52).
- Backup RPC: Hiro-only for now (accepted risk until there's outside money).
- #50–#53 and #68 have his reviews; #53 is the priority (it watches the pre-rotation wallet).

## 2026-12-01 resync

- origin/main `da0bb67`. #104 merged and live (observe). #112 and #113 deployed, holds recorded, KILL off since 27 Nov (Matt). The dedupe on 11-27 is done: #111 has a single comment.
- Matt asks for urgent reviews of #115 (tip retry) and #120 (USDCx owner withdrawal, 900 USDCx out of the 1,198.06 hold). He'll deploy both together and run the withdrawal attended.
- Both merged on main together: tsc clean, 546/0. CI green on both.
- #115: approve. R115-1 Info (any 404 is retried once), R115-2 Info (watch the `[tip]` lines).
- #120: approve.
  - R120-1 Medium (process): a confirm timeout after 10 minutes leaves no command to record a USDCx flow (`m1:flow add` is STX-only). The drawdown halt and over-claim alerts follow, failing closed with KILL on. Don't re-run while pending.
  - R120-2 Low: the STX timeout hint was dropped.
  - R120-3 Info: the STX-unit drawdown drifts (adaptive allocation only, off by default).
- Replies in docs/assessment/drafts-2026-12-01/, post-5.sh for Hillary to run.

## 2026-12-01 later: beads and reviews

- origin/main `197b449`: #115 and #120 merged. Matt fixed R120-1 (token withdrawals poll until confirmed) and R120-2 before merging. post-5.sh ran twice; the second run failed on GitHub's side and made no duplicates.
- #121 (sBTC owner withdrawal) reviewed: approve. Typecheck clean, 547/0.
- Matt's 11-24 reviews on our PRs, now answered. Each branch has main merged in and is pushed to the fork:
  - #50 (471e12e): R50-1 doc.
  - #51 (83a453f): R51-1 LC_ALL=C; R51-2 `comm`, with kernel threads skipped by parent PID.
  - #52 (db2475a): R52-1 to R52-4, with Hillary's decisions (trend mode allowed with conditions; Matt's capital-move rule).
  - #53 (63c931d): R53-1 High, the default watched wallet is now the current one plus the old one; R53-2 allowlist-drift test; R53-3 doc. 588/0. R53-4: GitHub Action in a private repo (Hillary).
  - #68 (492e765): R68-1 rows; R68-2 the test now sees helper reads. 547/0.
- Replies in drafts-2026-12-01/, posted by post-6.sh (Hillary).
- Beads: ds-rmp.3.22 closed (R105-2 accepted by Matt, carried to G8 ds-rmp.7.8). Progress notes on A3, A4 to A7 and B2.
- Later on 12-01:
  - D4 is on fork branch sec/d4-public-evidence (96a747f): pilot archive, hardcoded wallet set and tamper checks, CSP. 551/0. The archive matches gist revision 4ef63a0f: same sha256, identical in-window samples, reproduces 97.3%.
  - F1: Dependabot #114, #72 and #73 all pass merged together (root 546/0, clarinet 127/0), with clean lockfiles. Approve.
  - C12: the devnet mnemonics' 12 mainnet addresses hold 0 STX and spam tokens only, and none is used by DeepStack.
  - post-7.sh (skips anything already done) opens the D4 PR and approves the Dependabot PRs. dedupe-4.sh deletes the 4 duplicate reviews.
- E1 is PR #123 (sec/e1-docs-claims a0ac936). post-8.sh ran twice, and the guard skipped the second run.
- 12-02: D1 = PR #124, B7 = PR #125 (post-9.sh ran twice, and the guard skipped the second run). B3 is held until a real age round trip runs. #68 now has the D1 env rows (dce355f). All our branches merged on main together: 576/0.

## 2026-12-04 resync

- origin/main `ac90289`: Matt merged #50 (A5 halt), #51 (A6 host review), #52 (A7 change policy), #53 (A4 watcher), #68 (B2 env reference) on 12-01. Verified on a main worktree: 590/590, tsc clean; all seven files present (halt.sh, install-halt-access.sh, host-review.sh, CHANGE_MANAGEMENT.md, ENV_REFERENCE.md + test, WALLET_WATCHER.md, src/watcher/).
- Beads: closed ds-rmp.1.7 (A7; #52 merged by Matt with his review comment + Hillary's R52-1..4 decisions — no formal GitHub approvals, substance met) and ds-rmp.2.2 (B2; acceptance met on main, production-values manifest continues under B3). Notes on A3 (#52 was the precondition for code-owner review; /protection endpoint 404s with pull-only token, ask Matt), A4 (#53 merged; Action + test alert remain, Hillary), A5 (#50 merged; install + drill remain), A6 (#51 merged; supervised VPS run remains), ds-rmp.3.21 (v2→v3 protections mapping from the #127 review), ds-rmp.4.1 (safe=false evidence below), ds-rmp.1.1 (backup-ceremony question for Hillary).
- Branch protection: branches API still protected=true. The /protection detail endpoint 404s with our token (pull-only), so code-owner-review enforcement and native secret scanning stay unverifiable from here. CI does run a Secret scan job (green on #127/#128).
- Reviews (drafts-2026-12-04/, post-10.sh for Hillary):
  - #128 (wallet read check): approve. Nonce + balances share one pinned block (PINNABLE covers /v2/accounts); balance+locked semantics (R111-1) so no stacking false-trigger; gates XYK via act() and DLMM via dlmmLiveGate; lastWalletRead only advances on a pass, so a bad node stays halted. R128-1 Info (nonce-read failure skips with only a console warning), R128-2 Info (memory-only trusted read). 602/602, tsc clean on the branch.
  - #127 (v3 note section 11): approve as draft. Facts verified (1.03^12=1.426; 860ae66 is the August silent-read fix; the 2026-11-12 backtest script is genuinely not in the repo — analysis/ holds the July XYK band models). R127-1 Medium: map v2's #59/#60 protections into v3 explicitly (W-01 designed away; W-02 accept step for keeper changes; W-03 role separation at initialize; N5 supply bound; C10 deploy bar in section 8). R127-2 Low: backtest script belongs in analysis/.
- Live agent: telemetry fresh (last sample 12-04 19:12Z, 30-min cadence). safe=false in 95/95 samples of the last 48h, starting 12-02 16:44Z — one cycle BEFORE the 17:14Z owner withdrawal (xBase 523612→0, free STX 1223→52.9; portfolio now ~2,887 STX in the XYK LP). Reason not visible off-host (metrics carry no halt reasons — the D1 gap). Question for Matt: deliberate KILL for the attended withdrawal, or an unrecorded-flow drawdown halt (R120-1)?
- Our open PRs #122 (D4), #123 (E1), #124 (D1), #125 (B7): no reviews from Matt yet. F1: no open Dependabot PRs.

## 2026-12-04 D2 built (RPC budget + caps review)

- Branch sec/d2-rpc-budget on the fork (from ac90289). New src/m1/rpc-budget.ts: trailing-60s counter of Stacks API requests + 429s, instrumented at hiroFetch, latestBlock and the nonce gate (together exactly the Stacks API set; third-party fetches not counted). Cycle-end check in agent-cli: over 80% of RPC_BUDGET_PER_MIN (default 50, 900 with HIRO_API_KEY) or any 429 -> console warn + rpc-budget journal line + healthcheck fail. Attention, not a gate. Misconfigured budget alerts as misconfigured (R3-2).
- Harness: fake fetch feeds the real counter; resetHarness resets it; new env vars in ENV_KEYS_CLEARED. 8 unit + 2 harness tests (over-threshold journals + pings fail without stopping the trade; quiet cycle silent). Root 600/600 (590 before), clarinet 127/127, tsc clean. The B2 env-reference test caught the two new vars until documented — working as designed.
- docs/RPC_BUDGET.md: budget math (cycle ~20-25 calls today with the DLMM position empty; 1+2N for N bins; August's 51-bin position ≈ 120-130 calls, over 50/min unauthenticated — the August 429 incident shape) + caps reviewed against the live book (read-only, 2026-12-04: XYK 0.5099 sBTC + 118,222 STX ≈ $50.7k; DLMM ±3-bin depth ≈ $2.5k, ±10 ≈ $42k): no cap needs changing; DLMM local-share cap (10% of ±width depth) bites first by design. Reproduce script embedded in the doc.
- PR body drafts-2026-12-04/pr-d2.md; post-11.sh opens the PR (Hillary). Expected trivial merge collision with #128 on the pingHealthcheck line, noted in the PR body. Bead ds-rmp.4.2 in_progress; remaining: PR, merge, on-host drill (RPC_BUDGET_PER_MIN=1 cycle).
- On-chain check for the safe=false question: last wallet txs are the 12-02 16:49-16:52Z owner withdrawals (nonces 102-104); nothing since, nothing unexpected. safe=false began 16:44Z, before the withdrawal — consistent with a deliberate KILL for the attended window, still needs Matt's confirmation.
- Posted (Hillary, single runs; guards skipped the repeats): #128 and #127 approved via post-10.sh; D2 PR opened as #129 via post-11.sh. CI on #129: all 6 checks green (test, contract-test, Dependency audit, CodeQL, Secret scan).

## 2026-12-05

- Nothing merged overnight; #122-#125, #127, #128, #129 all open (CI green on #129). #126 was a duplicate of #127, closed by Matt.
- Bead review at Hillary's request: only ds-rmp.1.7 (A7) and ds-rmp.2.2 (B2) meet their close conditions (both closed 12-04). The rest carry named remaining work (merges, drills, Matt actions) — kept open, conditions recorded.
- Message to Matt with his asks drafted at drafts-2026-12-05/msg-matt.md: KILL confirmation, merge queue (#122-#125, #129 + his #127/#128 approved), code-owner review + write access (A3), key-backup ceremony evidence (A1), A5/A6 supervised sessions (+B3 round trip), C11/C12, v3 section-11 decision with the R127-1 mapping.

## 2026-12-05 G1 validation + a correction

- Status saved on ds-rmp (STATE 2026-12-05 note: what's closed, what's waiting on whom, resume point).
- Discovery: #59/#60 (the v2 C9/C10 fix PRs) were closed UNMERGED on 2026-11-17 when v2 was kept off mainnet. My posted #127 review said "merged protections" — correction drafted (drafts-2026-12-05/r127-correction.md, post-12.sh, guarded). Substance of R127-1 unchanged, stronger: the protections survive only in the design record, so ds-rmp.3.21 is load-bearing. Noted on 3.21.
- G1 (ds-rmp.7.1) worked: ARCHITECTURE-OVERVIEW.md re-validated against ac90289 — 8 of 9 stale caveats verified resolved in code (C1-C8, B4/B5), doc updated (caveats marked RESOLVED, hot wallet = SP33TPST, trust boundaries, new section 7 change list); GATE-G1-EVIDENCE.md written: documents validated, method, discrepancies, NFR targets table (availability, RPO/RTO, loss limits, exposure caps vs the 12-04 book, RPC budget, fail-closed, change freeze, no-outside-deposits), sign-off block. Evidence recorded on the bead. AWAITING Hillary's sign-off decision (close on her signature vs hold for Matt's countersign — bead acceptance requires two-person only for G8).
- G1 CLOSED (P1 track) on Hillary's sign-off, recorded in GATE-G1-EVIDENCE.md section 4; Matt's countersign added to his message as a courtesy ask (item 7). First production gate passed.
