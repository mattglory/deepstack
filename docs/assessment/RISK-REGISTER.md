# Risk register

Baseline `690c5b0`, assessed 2026-11-03. This register is the canonical, de-duplicated list of findings. Each entry is tracked in Beads under epic **`ds-asm`** ("Assessment 2026-11"). Where an older issue already covers a finding, the existing issue is linked rather than duplicated.

**Type:**
- **V**: confirmed vulnerability or defect (seen in code or chain).
- **R**: potential risk (real only if a stated precondition holds).
- **G**: missing control (no evidence one exists).
- **E**: missing evidence (cannot be verified with current access).

**Owner roles** (see [TECHNICAL-LEAD-RESPONSIBILITIES.md](TECHNICAL-LEAD-RESPONSIBILITIES.md)):
- **OPS**: founder / operator (Matt).
- **SEC**: security & DevOps lead (Hillary).
- **ENG**: engineer (today Matt; a second engineer is recommended).
- **EXT**: outside reviewer or auditor.
- **LEGAL**: counsel.
- **CUST**: key custodian(s).

**Severity reflects impact at today's scale.** That is owner capital only, with no outside deposits: about $1,311 at the pilot's end (`PILOT_RESULTS.md`). The current USD value was not recomputed for this assessment. Several items rise to Critical the moment outside capital is accepted; that is noted per item.

## Summary

| ID | Area | Finding | Type | Sev. | Lik. | Beads |
|---|---|---|---|---|---|---|
| DSA-01 | Web3 / Ops | Post-rotation key exists only on the VPS: host loss = permanent fund loss | G | **High** (time-critical: rotation ~5 Nov) | Med | new |
| DSA-02 | Web3 | Agent key's 24-word phrase was exposed (VPS `.env`, browser wallet); rotation not run | V | **High** | Low–Med | ds-7ba.24 |
| DSA-03 | DevOps | Root deploy of unsigned `main` with `npm install` and root test runs on the key host | V | **High** | Low | new (absorbs part of ds-7ba.23) |
| DSA-04 | Governance | One person writes, merges, deploys, holds root and the key; no review, no branch protection; bus factor 1 | G | **High** | Med | new |
| DSA-05 | Ops / DR | No backup or DR for host state, no restore test, RPO/RTO undefined | G | **High** | Med | new |
| DSA-06 | Ops | Monitoring covers liveness only: no alert on unexpected fund movement, safety halts, KILL or XYK aborts; alert channel unverified | G | **High** | High | new |
| DSA-07 | App | Restart resets the drawdown baseline and the XYK trade ceiling (`Restart=always`) | V | Medium | Med | ds-7ba.21 (extended) |
| DSA-08 | Reliability | Hot-path pool read and every broadcast bypass RPC failover and timeouts; OpenRouter has no timeout; no cycle watchdog | V | Medium | Med | new |
| DSA-09 | Web3 / App | Allow-mode post-conditions cover only the input leg; DLMM withdraw has none and min-out = 1 | R | Medium | Low | new (absorbs ds-7ba.24 min-out item) |
| DSA-10 | Web3 / App | DLMM token identity and decimals taken from the RPC, unpinned | R | Medium | Low | new |
| DSA-11 | Web3 / App | Price trust: single oracle, no staleness check, min-out from the RPC quote only, DLMM open/withdraw not reference-checked | R | Medium | Low–Med | new |
| DSA-12 | App | AI layer can loosen risk (slippage up to 3%); NaN passes the clamp; no timeout; README claim false | V | Low | Low | new |
| DSA-13 | App | State files fail open (breakers re-arm on corruption); `metrics.json` non-atomic and silently resets | V | Low–Med | Low | new |
| DSA-14 | QA | Orchestration and broadcast paths untested (`agent-cli`, `dlmm-recenter-exec`, `actions`, CLIs) | G | Medium | High | new |
| DSA-15 | Web3 | v2 `recover-from-strategy` can be sandwiched (deposit before, withdraw after) | V | Medium (**High** once outside deposits exist) | Med | new (related: ds-xcr) |
| DSA-16 | Web3 | v2 deploy: DEPLOYER can front-run `initialize`; CLI defaults roles to the deployer hot key | R | **High** if it happens | Low | new (related: ds-xcr) |
| DSA-17 | Web3 | v2 strategy, guardian and fee-recipient changes are one-step (no acceptance) | V | Low | Low | new (related: ds-xcr) |
| DSA-18 | Web3 | Old key remains v1 admin and receiver owner after rotation; FlashStack still approves the receiver | V | Low | Low | new |
| DSA-19 | Web3 | v2 mainnet signing unproven (HW wallets), key-3 holder undecided, strategy key custody unknown | E | **High** (gate) | n/a | ds-xcr.15 |
| DSA-20 | Assurance | No independent assurance: reviewer is now an insider; no professional audit, bug bounty, SECURITY.md or Clarity static analysis | G | **High** (gate) | n/a | new |
| DSA-21 | Integrity | Public claims drift: dashboard uptime tile ~63% against a claimed 97.3%; pilot not reproducible from metrics; README overstatements; dashboard trusts the gist for the wallet shown | V | Medium | High | new (relates ds-7ba.25, ds-7ba.19) |
| DSA-22 | DevOps | Production config not reproducible (~60 undocumented env vars), no IaC, no staging | G | Medium | High | new |
| DSA-23 | DevOps | Deploy defects: missing `journal/` dir, no restart, no rollback, wrong `journalctl` unit name | V | Low–Med | Med | ds-7ba.23 |
| DSA-24 | DevOps | CI hardening: tag-pinned actions, no `permissions:`, no secret scanning | V | Low | Low | new |
| DSA-25 | App | Endpoint tokens logged; loose Hiro host regex; no https enforcement | V | Low | Low | new |
| DSA-26 | Web3 / App | No chain-id assertion in v2 tooling; DLMM path ignores `STACKS_NETWORK`; `vault-v2-cli` all Allow mode | V | Low | Low | new |
| DSA-27 | App | KILL semantics: cwd-relative, per-cycle only, fails open on EACCES; two operator CLIs don't require KILL | V | Low | Low | new |
| DSA-28 | Infra | Host hardening unverifiable: root SSH, no fail2ban/MFA, provider/OS/snapshots unknown, `.env` perms not enforced | E | Medium | Med | new |
| DSA-29 | Secrets | Gist classic PAT covers every gist; healthcheck URL is a capability; devnet mnemonics' mainnet funding unverified | V/E | Low | Low | new |
| DSA-30 | Governance | Tracking is local-only (Beads, no remote); GitHub issues closed while partly unresolved; grant agreement unavailable | G | Low | n/a | ds-7ba.19 |
| DSA-31 | Debt | Mislabelled legacy code on the hot path; dead flash code; duplication; stale and contradictory docs | V | Low | n/a | ds-7ba.25, ds-xcr.12 |
| DSA-32 | Governance | No IR runbook, access register, key policy, change management, vendor list, or continuity plan | G | Medium | n/a | new |
| DSA-33 | Compliance | Legal/regulatory position of a custodial third-party vault not assessed | E | **High** (gate) | n/a | new |

Counts:
- **High: 10** — DSA-01–06, 16, 19, 20 and 33. Four of them (16, 19, 20 and 33) are gates for outside capital, not risks to today's owner-only operation. DSA-15 joins them as a High once outside deposits exist.
- **Medium: 11**.
- **Low: 12**.
- **Critical: none at today's scale.** DSA-01, -02, -03 and -15 would be Critical with outside deposits.

---

## Details

Each entry covers evidence, impact, recommendation, dependencies, owner and acceptance criteria.

### DSA-01 Post-rotation key has no off-host backup
- **Evidence:**
  - `src/m1/rotate-key-cli.ts:18` ("The new key is written to an owner-only file and nowhere else").
  - `docs/PILOT_DEPLOY.md:36-37`.
  - No DR document anywhere describes key recovery.
  - The rotation is planned for ~2026-11-05 (ds-xcr notes, 2026-10-29).
- **Impact:** after rotation, any loss of the VPS disk or account permanently loses every asset in the agent wallet. Causes include provider failure, account suspension, an accidental rebuild and ransomware. The security goal (key only on the server) and the recovery goal (survive server loss) conflict, and neither is addressed.
- **Recommendation:** before running the rotation, decide on one of these and write it down:
  - (a) an encrypted backup of the new key in ≥ 2 physically separate places, under named custody, ideally not only with the VPS root holder; or
  - (b) explicitly accept host loss = fund loss, and cap the hot wallet at working capital with routine sweeps to a cold owner address.

  Recommended: both. The tool may need a `--backup-to` or an "export once to encrypted file" step.
- **Dependencies:** none. This **blocks the rotation (DSA-02)**.
- **Owner:** OPS decides; SEC reviews; CUST holds.
- **Acceptance:** a written key-custody note exists (who, where, how restored). A restore of the new key's address from the backup is demonstrated, by deriving the address on an offline machine, **before** funds move.

### DSA-02 Exposed agent key not yet rotated
- **Evidence:**
  - The VPS `.env` held the full 24-word phrase until at least 2026-10-27, contradicting the 2026-09-28 answer (review-38-41, N1).
  - The key was also imported into a browser wallet (`rotate-key-cli.ts:4-6`).
  - Hiro on 2026-11-02 shows the wallet unchanged, with the last agent tx on 2026-10-27.
  - ds-7ba.24 is open.
- **Impact:** anyone who ever obtained the phrase controls all agent funds, now and for every account derived from that phrase. No compromise has been observed, but nothing would alert on one (DSA-06).
- **Recommendation:**
  - Run the rehearsed rotation once DSA-01 is resolved.
  - Confirm that `OWNER_WITHDRAW_ADDRESSES`, any planned multisig signer and any strategy key do **not** derive from the old phrase.
  - Retire the browser-wallet import.
- **Dependencies:** DSA-01.
- **Owner:** OPS executes; SEC verifies on chain.
- **Acceptance:**
  - The old wallet is drained to dust.
  - The new address holds the exact amounts.
  - The migration is recorded and the dashboard history continues.
  - Written confirmation of the derived-address checks.
  - ds-7ba.24 is closed with txids.

### DSA-03 Root deploy pipeline is a key-exfiltration path
- **Evidence:** `deploy/install.sh:13,21,41-44`:
  - root;
  - `git pull --ff-only` of `main`, with no pin or signature;
  - `npm install`, not `npm ci`;
  - tests run as root in `/opt/deepstack` next to `.env`.

  Also:
  - `tsx`/esbuild devDependencies in production (unit `:39`);
  - esbuild postinstall;
  - `main` unprotected (`gh api`: `protected:false`).
- **Impact:** a compromised GitHub account or token, a malicious merged PR or a compromised npm package gets root on the hot-wallet host at the next install, and with it the key. This bypasses every on-chain cap.
- **Recommendation:**
  - Deploy a pinned, CI-green commit or signed tag.
  - Build as an unprivileged user outside `/opt/deepstack` with `npm ci --ignore-scripts`, or compile to `dist/` and run `node` with `--omit=dev`.
  - Never run tests on the host.
  - Keep `.env` readable only by the service user (or use systemd `LoadCredential=`).
- **Dependencies:** DSA-04 (branch protection) for the pin to mean anything.
- **Owner:** SEC designs; ENG implements; OPS approves.
- **Acceptance:** `install.sh` takes a commit SHA or tag, verifies it is on protected `main` and green, installs without root lifecycle scripts, never executes tests on the host, and keeps the previous release.

### DSA-04 No separation of duties; bus factor 1
- **Evidence:**
  - 239 of 251 commits by one author.
  - 46 PRs merged with `reviewDecision` empty on all, self-merged, 19 on 2026-10-27 alone.
  - No branch protection, CODEOWNERS or rulesets.
  - The same person holds root SSH, the hot key and signing.
- **Impact:**
  - Any error or compromise of that person's accounts goes straight to production.
  - If they are unavailable, nobody can safely stop, rotate or recover.
  - Outside reviewers and auditors will not accept self-approved changes on money paths.
- **Recommendation:**
  - Protect `main`: one required review from someone other than the author, plus required CI.
  - Add CODEOWNERS for `contracts/`, `deploy/`, `src/m1/actions.ts`, `dlmm-*`, `wallet.ts`, `rotate-key*` and `.github/`.
  - Give the second founder (SEC) the ability to engage KILL independently: a named non-root account or a documented path.
  - Write the "operator unavailable" plan.
- **Dependencies:** none.
- **Owner:** OPS (GitHub admin) and SEC.
- **Acceptance:**
  - The branch protection API shows required reviews and checks.
  - CODEOWNERS is merged.
  - SEC demonstrates engaging KILL without OPS.

### DSA-05 No backup or DR
- **Evidence:**
  - Only `watch.sh sync` exists: manual, journal and metrics only (`deploy/watch.sh:41-48`).
  - No restore procedure, RPO or RTO.
  - State files exist only on the VPS.
  - `metrics.json` is non-atomic and silently resets (`metrics.ts:147-153,323`).
- **Impact:** host loss means manual reconstruction of the pending re-add, failstreak and capital-flow state; the pilot evidence is lost; and the rebuild time is unbounded.
- **Recommendation:** see [DATA-AND-DISASTER-RECOVERY.md](DATA-AND-DISASTER-RECOVERY.md) §5: an automated encrypted off-host backup, a rebuild runbook, and one timed restore drill.
- **Dependencies:** DSA-22 (config manifest).
- **Owner:** SEC.
- **Acceptance:** a daily backup job with a verified checksum, and a restore drill on a scratch VM completed and recorded with its measured RTO.

### DSA-06 Monitoring does not cover funds or safety events
- **Evidence:**
  - Alerts fire only on cycle throw, DLMM/flash/publish failure and silence (`agent-cli.ts:867-889`).
  - No on-chain watcher exists.
  - The XYK abort path is not wired to alerts (`:263-275`).
  - KILL, safety halts and the trade cap are silent.
  - healthchecks.io integrations are UNKNOWN.
- **Impact:** a key theft or a runaway strategy would be noticed only by someone happening to look. The 2026-09-21 incident ran ~7 h before a human noticed.
- **Recommendation:**
  - Add an independent watcher, **not on the VPS**, polling the wallet: alert on any outgoing transfer or contract call not in the agent's own journal, and on a balance drop > X%.
  - Alert on safety halt, KILL, XYK abort, trade cap reached and low fee reserve.
  - Send a test alert end to end.
- **Dependencies:** none.
- **Owner:** SEC.
- **Acceptance:** each alert type has fired once in a drill and reached two people.

### DSA-07 Restart resets risk limits
- **Evidence:**
  - `agent-cli.ts:652` (`let trades = 0`) and `:677,700-703` (`sessionStart` from the first snapshot).
  - Unit `Restart=always`, `StartLimitIntervalSec=0`.
  - The unit comment `:35` calls the cap a "LIFETIME" cap.
- **Impact:**
  - A crash loop allows unlimited XYK trades (each still capped).
  - Each restart **re-baselines the 15% drawdown halt**, so a slow loss across restarts never trips it.
- **Recommendation:** persist both (the DLMM counters already use this pattern), or reword the unit, SAFETY_CONTROLS and README and add an absolute drawdown floor stored on disk.
- **Owner:** ENG.
- **Acceptance:** a test simulates a restart and asserts that the remaining budget is 60−N and the baseline is unchanged.

### DSA-08 Failover and timeout gaps
- **Evidence:**
  - `stacks.ts:61-68` (no `client` → SDK default URL, no timeout, no key), called every tick via `pool.ts`.
  - `actions.ts:117`, `dlmm-execute.ts:75`, `flash-rebalance-exec.ts:107,136` broadcast with no failover.
  - `ai/tune.ts:63-71` has no timeout.
  - `rpc.ts:57-71`: the timeout does not abort the fetch.
- **Impact:** a Hiro hang stalls the cycle until the dead-man's switch (~45 min). A Hiro outage stops broadcasts even with a configured fallback. The "no single point of failure" comment (`rpc.ts:1-7`) is untrue.
- **Recommendation:** route all reads and broadcasts through `withRpc` with `AbortSignal.timeout`, and add a per-cycle watchdog.
- **Owner:** ENG.
- **Acceptance:** a test with a hung mock RPC shows the cycle completing or failing within the watchdog limit; the broadcast fails over to the configured fallback.

### DSA-09 Post-conditions cover only the input leg
- **Evidence:**
  - `actions.ts:73` (Allow mode).
  - `dlmm-execute.ts:21`.
  - `dlmm-recenter-exec.ts:466-476` (withdraw with `allowNoInputCaps`, min-out 1).
  - `flash-rebalance-exec.ts:133-134`.
- **Impact:** wallet assets other than the input leg (sBTC, USDCx, LP) are protected only by trust in Bitflow, FlashStack and the token contracts. With DSA-10, an RPC-substituted trait would also run with `tx-sender` = the agent.
- **Recommendation:**
  - Add explicit "sends ≤ 0" post-conditions for every non-input asset on every autonomous call.
  - Derive the withdraw min-outs from the read position with a tolerance (5–10%).
- **Owner:** ENG; SEC reviews.
- **Acceptance:** a transaction snapshot test shows a post-condition for every asset held, per call type.

### DSA-10 DLMM token identity from the RPC
- **Evidence:** `dlmm-read.ts:229-231`; `dlmm-recenter-exec.ts:114-123,153-158,292,350,474,559`.
- **Impact:** a malicious or compromised RPC could cause mis-sizing (decimals) or a substituted trait. Whether the Bitflow router rejects mismatched traits is UNKNOWN.
- **Recommendation:** pin `xToken`, `yToken`, the asset names, the decimals and `coreAddress` per pool in `DLMM_POOLS`; skip the cycle on mismatch.
- **Owner:** ENG.
- **Acceptance:** a unit test where the RPC returns a different token leads to a skip with an alert.

### DSA-11 Price and quote trust
- **Evidence:**
  - `safety.ts:30-64`: CoinGecko only, no `last_updated_at`.
  - `quotes.ts:18-96`: min-out from the RPC quote.
  - `dlmm-recenter-exec.ts:447,466`: open and withdraw before any reference check.
  - DefiLlama is a separate single source (`:138-150`).
- **Impact:** a manipulated quote loosens the min-out (sandwich within the caps). A manipulated DLMM bin can trigger a withdraw. A stale oracle is trusted within ±5%.
- **Recommendation:**
  - Floor min-outs by the reference.
  - Add a staleness check.
  - Use a median of two sources, failing closed on disagreement.
  - Reference-check before the DLMM open and withdraw.
- **Owner:** ENG; SEC reviews.
- **Acceptance:** tests for a stale price, source disagreement and a deflated quote each produce no broadcast.

### DSA-12 AI layer can loosen risk
- **Evidence:**
  - `ai/tune.ts:26,63-71,78-82`: the clamp allows slippage up to 300 bps against a 100 bps default.
  - `agent-cli.ts:404-409`.
  - README "can make the agent more cautious, never less".
- **Recommendation:** use `min(base, ai)` for slippage and `max(base, ai)` for the band; apply `Number.isFinite`; add a timeout; correct the README.
- **Owner:** ENG.
- **Acceptance:** a test that model output raising slippage is ignored; a NaN test.

### DSA-13 Fail-open state files
- **Evidence:** `dlmm-failstreak-state.ts:18-35`, `flash-failstreak-state.ts:18-26`, `metrics.ts:146-153,323,353,386,410`, `experiment.ts:47-52`.
- **Recommendation:** use atomic writes everywhere; treat an unreadable breaker as tripped and alert; refuse to overwrite a corrupt `metrics.json` (move it aside instead).
- **Owner:** ENG.
- **Acceptance:** corrupt-file tests per state file.

### DSA-14 Orchestration untested
- **Evidence:** [TESTING-AND-QA-ASSESSMENT.md](TESTING-AND-QA-ASSESSMENT.md) §2.
- **Recommendation:** §6 of that document: make `agent-cli` importable and add a fault-injection harness for `dlmm-recenter-exec`.
- **Owner:** ENG.
- **Acceptance:** an integration test per decision branch; fault injection at every recenter step; CI green.

### DSA-15 v2 recovery sandwich
- **Evidence:**
  - `contracts/deepstack-vault-v2.clar:404-415`: no pause condition.
  - `:221-227`: idle deposit mints at the current price.
  - `:494`: unpause with no timelock.
  - Probe P1 in `.beads/review/assessment-2026-11-03/zz-probe-new.test.ts`: attacker +16.67 STX, holder 100 → 83.33.
- **Impact:** existing holders lose value to an observer who deposits before a recovery and exits after. Bounded by `max-tvl`; needs capital for ~288 blocks.
- **Recommendation:** require deposits paused (or a written-off epoch) in `recover-from-strategy`; timelock `unpause-deposits` after a write-off; add a value-transfer invariant to the fuzz.
- **Dependencies:** a v2 redeploy, so it must be fixed before the mainnet deploy.
- **Owner:** ENG fixes; SEC and EXT review.
- **Acceptance:** P1 is flipped to assert the fix and passes; the invariant is added; the redeployed bytes are verified.

### DSA-16 v2 initialize front-run and insecure CLI default
- **Evidence:** `deepstack-vault-v2.clar:187-189`; `src/m1/vault-v2-cli.ts:146-191` (deploys from `STACKS_PRIVATE_KEY`; `initialize` defaults admin, guardian and fee recipient to the deployer).
- **Impact:** total. A hostile or erroneous initializer captures every future sweep. Undoing it takes a 7-day timelock.
- **Recommendation:** deploy from a fresh key; run deploy, link and initialize back to back; require all principals explicitly; refuse admin = deployer or a non-multisig admin; verify state before announcing.
- **Owner:** ENG; SEC reviews the runbook.
- **Acceptance:** a CLI test that refuses the defaults; a runbook rehearsed on testnet.

### DSA-17 v2 one-step role changes
- **Evidence:** `deepstack-vault-v2.clar:574` (`confirm-strategy` callable by anyone after maturity); probe P3.
- **Recommendation:** a two-step accept for the strategy, or a mandatory 1-µSTX sweep rehearsal.
- **Owner:** ENG.
- **Acceptance:** a test plus a design-note update.

### DSA-18 Old key keeps contract roles
- **Evidence:** on-chain reads (annex A2 §1): the v1 admin and receiver owner are `SP23PF43…`, and the receiver is still approved on FlashStack.
- **Recommendation:** queue a v1 admin change to the new key or the multisig (or publicly mark v1 dead); ask the FlashStack admin to `remove-approved-receiver`.
- **Owner:** OPS.
- **Acceptance:** on-chain state shows the new admin, or a documented decision; the FlashStack approval is false.

### DSA-19 v2 key ceremony unproven
- **Evidence:** `VAULT_V2_DESIGN.md:56-59` (key 3 to be re-decided after `8e35f09`); R18-2 accepted as a mainnet gate; no document on strategy key custody.
- **Recommendation:** a key ceremony document; hardware-wallet 2-of-3 proven on testnet with the real devices; a key-3 custodian outside the operating team; strategy key custody and Deny-mode strategy transactions.
- **Owner:** OPS and SEC; CUST.
- **Acceptance:** testnet txids signed by the hardware devices; a signed custody record.

### DSA-20 No independent assurance
- **Evidence:** `README.md:151-156`; no SECURITY.md; no bug bounty; `clarinet check` not in CI; the fuzz covers solvency only.
- **Impact:** outside depositors would rely on internal review only. The team itself committed to outside review (`VAULT_V2_DESIGN.md:310`).
- **Recommendation:**
  - Budget and engage an outside Clarity auditor for v2 + token, plus a lighter review of the signing and deploy path.
  - Add SECURITY.md.
  - Consider a modest bounty after the audit.
- **Owner:** OPS (budget); SEC (scope, coordination); EXT.
- **Acceptance:** an audit report on a tagged commit, with findings closed or accepted by a named approver.

### DSA-21 Public claims drift from evidence
- **Evidence:**
  - Dashboard uptime about 63% (`index.html:499,527-530`; `metrics.ts:55`) against 97.3% in `README.md:95` and `PILOT_RESULTS.md`.
  - `PILOT_RESULTS.md:241` reproducibility claim is now false.
  - README "kill switch … instantly" (it is per cycle, ≤ 30 min).
  - "Failure streak stop" (DLMM and flash only).
  - "AI … never less" (false, DSA-12).
  - Dashboard takes the wallet from the gist (`index.html:483,606-612`; `pnl-math.js:98-110`).
  - `FLASH_REBALANCE.md` contradicts itself (ds-7ba.19).
  - `PILOT_RESULTS.md:78` against `:162` (incident count).
- **Impact:** grant, investor and depositor trust. The project's main differentiator is "every number can be checked".
- **Recommendation:** add `pilotEndedAt`, archive the pilot-window metrics in the repo, hardcode the wallet set in the HTML, correct the README wording, and fix the doc contradictions.
- **Owner:** OPS (claims); SEC reviews.
- **Acceptance:** the dashboard shows the pilot uptime matching PILOT_RESULTS; a claims checklist with each claim linked to code or a txid.

### DSA-22 Configuration and environments not reproducible
- **Evidence:** grep of `process.env` against `.env.example` (about 60 missing); no IaC; no staging host.
- **Recommendation:** an env reference (name, default, purpose, secret?); a production manifest of the values in the backup; a cloud-init or Ansible provision; a testnet or observe-mode staging instance on a separate host and key.
- **Owner:** SEC.
- **Acceptance:** a fresh VM reaches observe mode from the docs plus the backup without tribal knowledge.

### DSA-23 Deploy defects
- **Evidence:** ds-7ba.23 (journal dir, `npm install`); `install.sh:46-48` (no restart); no rollback; `install.sh:61` (`journalctl -u deepstack`).
- **Owner:** ENG.
- **Acceptance:** ds-7ba.23 verification (a fresh-VM install succeeds); a rollback step rehearsed once.

### DSA-24 CI hardening
- **Evidence:** `.github/workflows/*.yml`.
- **Recommendation:** pin actions by SHA, add `permissions: contents: read`, add a gitleaks job, enable GitHub secret scanning and push protection.
- **Owner:** SEC.
- **Acceptance:** the workflow diff is merged; scanners are green.

### DSA-25 Endpoint secrets in logs
- **Evidence:** `rpc.ts:21,59,85,87`; `config.ts:5`.
- **Recommendation:** redact URLs in logs, match the host exactly, require https.
- **Owner:** ENG.
- **Acceptance:** unit tests.

### DSA-26 Network and chain-id assertions
- **Evidence:** `agent.ts:277-295`; `dlmm-execute.ts:69,75`; `vault-v2-cli.ts:118-122`; `vault-v2-multisig-cli.ts:157`.
- **Recommendation:** assert `w.network === "mainnet"` in the DLMM and flash gates; assert the chain-id against `/v2/info` in v2 tooling; use Deny mode with exact post-conditions in `vault-v2-cli`.
- **Owner:** ENG.
- **Acceptance:** tests.

### DSA-27 KILL semantics
- **Evidence:** `safety.ts:85`; `dlmm-recenter-exec.ts:376,402`; `dlmm-recenter-cli.ts`; `presplit-cli.ts`.
- **Recommendation:**
  - Use an absolute KILL path.
  - Re-check it before each broadcast in multi-step sequences.
  - Treat a stat error as killed.
  - Require KILL in all CLIs that broadcast from the agent wallet.
  - Correct "instantly" in the README.
- **Owner:** ENG.
- **Acceptance:** tests; a doc fix.

### DSA-28 Host hardening unverifiable
- **Evidence:** `provision.sh:35-46` (root key login on); provider, OS, snapshots, MFA and the SSH key list are all UNKNOWN.
- **Recommendation:**
  - A host review session with OPS (read-only): `sshd -T`, `ufw status`, `systemctl status`, the authorized_keys list, unattended-upgrades logs, `.env` perms, the snapshot setting and the provider MFA.
  - Disable root login; use named users; add fail2ban.
  - Set the provider console to hardware-key MFA.
- **Owner:** SEC with OPS.
- **Acceptance:** a host baseline checklist completed and recorded.

### DSA-29 Secret scope and hygiene
- **Evidence:** `publish.ts:35-67` (classic PAT); `journal.ts:37-45`; `clarinet/settings/Devnet.toml`.
- **Recommendation:** use a fine-grained token on a dedicated GitHub account, treat the healthcheck URL as secret, and confirm the devnet mnemonics' mainnet addresses are unfunded (or switch to the Clarinet defaults).
- **Owner:** SEC.
- **Acceptance:** token replaced; check recorded.

### DSA-30 Tracking and grant evidence
- **Evidence:**
  - The Beads Dolt `remotes: {}`.
  - GitHub issues #1–10 are closed while #6 and #8 remain partly unresolved.
  - ds-7ba.19 (grant agreement text never received).
- **Recommendation:** choose a shared tracker (a Beads remote, or GitHub issues mirrored from the register); obtain the grant agreement.
- **Owner:** SEC and OPS.
- **Acceptance:** a shared backlog both founders can see; ds-7ba.19 closed.

### DSA-31 Technical debt and stale docs
- **Evidence:** [TECHNICAL-DEBT.md](TECHNICAL-DEBT.md); ds-7ba.25; ds-xcr.12.
- **Owner:** ENG.
- **Acceptance:** per item in that document.

### DSA-32 Missing operational policies
- **Evidence:** [GENERAL-IT-ASSESSMENT.md](GENERAL-IT-ASSESSMENT.md) §4.
- **Recommendation:** a minimum governance pack: asset and access register, key management policy, IR runbook, change rule, vendor list, continuity plan.
- **Owner:** SEC drafts; OPS approves.
- **Acceptance:** documents exist, both founders have read them, and one IR tabletop exercise has been held.

### DSA-33 Legal and regulatory position
- **Evidence:** no document addresses it. v2 is custodial in practice (Matt agreed 2026-10-08, ds-xcr.12).
- **Impact:** operating a custodial pooled vault for third parties may be regulated activity depending on the jurisdiction. That is UNKNOWN; this assessment gives no legal opinion.
- **Recommendation:** get legal advice before any outside deposit.
- **Owner:** OPS; LEGAL.
- **Acceptance:** a written opinion or a decision on file.
