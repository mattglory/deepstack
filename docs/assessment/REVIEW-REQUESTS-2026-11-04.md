# Review requests for Matt: PRs #49–#69 (2026-11-04)

**Status:** DRAFT for the lead to send. Nothing here has been sent.

**Basis:**
- Main is `4941e19` (#48 merged by Matt on 2026-11-03 22:55Z; tree identical to the reviewed `ae48970`).
- Every open PR was re-tested merged onto `4941e19`, then all 21 together in the order below: **522/522 unit, tsc clean, Clarinet 150/150**.
- CI is green on every head, and on main.

**Ask:**
1. Review in the order below. Each PR states the decision it needs.
2. Merge only what you approve. Nothing here is deployed by merging.
3. **Do not deploy** until the stopped-agent deploy in SERVER-SESSION-PLAN.md.

## Before you start: two things to know

### Four PRs get one more commit each before you review them (lead pushes on your OK)

An independent re-review this session found real issues in our own PRs. The fixes are ready but not pushed:

| PR | Local fix | What it fixes |
|---|---|---|
| #50 halt | `4e3d56b` | **Medium:** a `.pub` file holding two keys installed the second one with a shell. Also: root-owned `.ssh`; a bad sudoers rule no longer reports "installed" |
| #53 watcher | `3f11908` | **Medium:** with no webhook configured, the watcher reported healthy (heartbeat green, CRITICAL alerts to stdout only). Also: two doc bugs |
| #62 deploy | `2bce7a8` | **Medium:** a compromised agent could make root overwrite any file on the next deploy, through a symlink in `dashboard/` (reproduced). Also: the CI gate takes the latest GitHub Actions run of all four required checks |
| #51 host review | `3e5c079` | Adds outbound connections, DNS, containers, `systemd-analyze security`, log readers, monitoring agents |

A fifth fix, `8df4335` (it journals every new drawdown baseline, and validates `CYCLE_TIMEOUT_MS`), goes in a **new PR stacked on #69**, so the reviewed stack doesn't move.

### Two merge-order conflicts (both trivial)

| Pair | File | Resolution |
|---|---|---|
| #53 × #60 | `.gitignore` | Keep both blocks. Whichever merges second gets a merge-main commit from the lead |
| #56 × #58 | `agent-cli.ts`, one import line | **Avoid it:** merge #55 → #58 → #57 → #63. #63 already carries #56 with the line resolved; #56 then shows as merged. Review #56's own diff first |

## Merge order and per-PR requests

### Group 1: independent

| PR | Purpose | Security impact | Test evidence | Decision you need to make | Depends on |
|---|---|---|---|---|---|
| **#49** CODEOWNERS | Every change reviewed by an owner other than its author | Enables A3; inert until you protect `main` | Docs only | Merge first. Then: add `unixwhisperer` with write access, apply the §4 protection payload | — |
| #52 change policy | Change freeze and change-management rule | Makes the freeze binding | Docs | **Approve the freeze terms** (no v2 mainnet, no cap/TVL increase) | — |
| #54 SECURITY.md | Private vulnerability reporting | Disclosure channel | Docs | Turn on private vulnerability reporting in Settings | — |
| #61 CI hardening | SHA-pinned actions, read-only token, full-history gitleaks | Supply chain | Green, incl. Secret scan | Add `Secret scan` to the required checks | — |
| #62 hardened deploy | Pinned main commit + CI, unprivileged build, no tests on host, rollback | Removes the root `npm install` + test path on the key host (DSA-03, High) | Container-tested; symlink attack reproduced before the fix and blocked after | Accept that activation is not yet atomic (see below). **First run: agent stopped** | +fix `2bce7a8` |
| #68 env reference | Every `process.env` read documented, enforced by a test | Reproducible config | Mutation-checked | None | — |
| #50 independent halt | A restricted SSH key that can only engage KILL | Second-operator stop (DSA-04, High) | Validation tested on throwaway keys | Install + drill in the server session | +fix `4e3d56b` |
| #51 host review | Read-only host baseline | Makes host controls verifiable (DSA-28) | Smoke-run in a container | Run it in the supervised session | +fix `3e5c079` |
| #53 wallet watcher | Off-VPS funds-movement alerts | Detects drains (DSA-06, High) | 346/0; live delivery checks against a local endpoint | Confirm `OWNER_ALLOWLIST`; where it runs | +fix `3f11908` |
| #59 v2 contract | Close the recovery sandwich (W-01), two-step strategy change (W-02), role checks (W-03) | Contract behaviour (testnet only) | 15 new tests fail on the old contract and pass on the new one; 150/150 | Accept: recovery only after a write-off; no cancel for a pending strategy change (re-queue replaces it; sweeps wait for the timelock) | — |
| #60 v2 deploy tool | Pinned plan, deploy and verify; explicit roles; network checks | Prevents the initialize front-run and wrong defaults (DSA-16) | 17 tests | None until the rehearsal | #59 |

### Group 2: agent hardening (changes the live agent; nothing deploys on merge)

| PR | Purpose | Decision |
|---|---|---|
| #55 C7 | Fail closed on unreadable state; atomic writes | Before deploying: check that `journal/dlmm-failstreak.json` has integer fields |
| #58 C8 (holds #55) | KILL re-checked before every broadcast; mainnet asserts; endpoint hygiene | Check that `STACKS_API` / `STACKS_API_FALLBACKS` are https |
| #56 C4 | Pin DLMM pool tokens, core and decimals | Review the diff; lands via #63 |
| #57 C6 | AI tuning can only tighten | None |
| #63 B4 (holds #55–#58) | Agent loop testable; 13 integration tests | None |
| #64 C1 | Persist the XYK trade cap and the drawdown baseline | **Accept a permanent 15% baseline** (reset = delete the file; the follow-up journals each reset), or define a re-baseline policy |
| #65 C2 | RPC failover and timeouts; cycle watchdog | **Confirm 45 min** (the watchdog reports a long cycle and blocks new ones; it never aborts) |
| #66 B5 | DLMM fault injection (36 tests); fix for stranded tokens | None |
| #67 C5 | Two price sources, staleness, fail closed | **Set `COINGECKO_API_KEY` before deploying**: one source down now halts trading |
| #69 C3 | Deny mode for XYK and DLMM swaps; full fungible caps; DLMM withdraw minimums | **Accept or reject:** DLMM add/withdraw and flash stay in Allow mode (see below) |

## Open design decisions surfaced this session

1. **#69, DLMM add/withdraw in Allow mode (Medium).** Fungible caps cover the 13 listed assets, and today the wallet holds nothing unlisted (checked live). Two things are unguarded:
   - the 288 DLMM position NFTs, which in Allow mode only the pool contract code protects;
   - any asset the wallet acquires later.

   **Options:**
   - (a) Accept it for P1 and record it.
   - (b) The lead adds live-balance guards on top of the static list (it can only add guards, never drop one), plus "pool sends ≥ Σmin" on withdraw.
   - (c) Name the per-bin NFT burns and move withdraw to Deny.

   **Recommendation:** (b) now, (c) before P2.
2. **#62, non-atomic activation (Medium).** Files are replaced in place under the live service. A crash mid-copy leaves mixed code, and `Restart=always` would run it.
   - **Mitigation now:** deploy only with the agent stopped (already required for the first run).
   - **Proper fix:** a `current -> releases/<sha>` symlink swap, with state moved out of the code tree.

   Decide whether it blocks G4.
3. **#64, reset authorization.** Resetting the drawdown baseline needs only file access on the host. The follow-up makes every reset visible in the journal. A two-person reset would need an operator command with a reason. Decide whether P1 needs that.
4. **#59, the W-01 residual.** Never unpause deposits while the strategy holds unreturned STX after a write-off. This goes in the runbook.

## After your merges

The lead verifies:
- main's tree and CI after each merge;
- `gh api repos/mattglory/deepstack/branches/main/protection`;
- that a direct push is refused.

Branch protection is applied only after `unixwhisperer` has write access, so that CODEOWNERS can take effect.
