# Access and decisions

Last updated 2026-11-04 (session 3).

**Owner:** the security lead. Items are tracked in Beads; IDs are given.

## 1. Decisions required from Matt (operator)

| # | Decision | Why it matters | Blocks | Beads |
|---|---|---|---|---|
| M1 | **Do not run the mainnet key rotation until A1 is agreed and set up** (custodians named, their public keys on the server, the backup tool merged) | Otherwise server loss = permanent fund loss | A2, G3–G5 | ds-rmp.1.1 |
| M2 | Approve or amend the key custody design (`docs/KEY_CUSTODY.md`, PR `sec/a1-key-backup-gate`) and review the code change to `rotate-key-cli.ts` | Changes his rotation tool | A1 → A2 | ds-rmp.1.1 |
| M3 | **Add `unixwhisperer` as a collaborator with write access**, then apply branch protection to `main` (§4) | CODEOWNERS ignores owners without write access; only an admin can protect `main` | A3, B1, B6, A8 | ds-rmp.1.3 |
| M4 | Install the independent halt access (`deploy/install-halt-access.sh <lead's .pub>`) and run the drill | Lets someone other than him stop trading | A5, G3 | ds-rmp.1.5 |
| M5 | Run `deploy/host-review.sh` in a supervised session; share the output privately | Every host control is UNKNOWN until then | A6, B1, G4 | ds-rmp.1.6 |
| M6 | Approve the change-freeze and change-management policy (PR `sec/a7-change-management`) | Makes the freeze binding | A7 | ds-rmp.1.7 |
| M7 | Review and approve each agent-hardening PR **before** deploying it (C4, C6, C7, C8) | They change the live agent's behaviour (tightening only) | C-items, G3 | ds-rmp.3.* |
| M8 | Review the v2 contract and deploy-tool changes (C9, C10) | Contract behaviour | C14, E3 | ds-rmp.3.9/3.10 |
| M9 | Provide the access-register facts (§3) | Access register (A5/A6) | A5, A6 | ds-rmp.1.5 |
| M10 | Answer the open questions from 2026-10-29: do `OWNER_WITHDRAW_ADDRESSES`, any planned multisig signer, or the strategy key come from the old phrase? Has `m1:narrow-key` run on the VPS? | Rotation scope | A2 | ds-7ba.24 |
| M11 | Provide the grant agreement text | Long-standing | ds-7ba.19 | ds-7ba.19 |
| M13 | **Decide:** #69 DLMM add/withdraw Allow-mode residual (accept / live-balance guards / Deny with named NFT burns); #62 non-atomic activation (blocks G4 or not); #64 reset authorization (file access vs an operator command) | Open design decisions from the session 3 re-review | C3, B1, C1 | ds-rmp.3.3 / 2.1 / 3.1 |
| M14 | Schedule the supervised server session ([SERVER-SESSION-PLAN.md](SERVER-SESSION-PLAN.md)) and provide a scratch VM for the restore drill | A6, A5 drill, B3, first deploy | A5, A6, B1, B3 | ds-rmp.1.6 |
| M12 | Retire the old key's contract roles after rotation (v1 admin hand-off; ask FlashStack to de-approve the receiver) | Exposed key keeps powers | C11 | ds-rmp.3.11 |

## 1a. PRs awaiting Matt's review (21 open: #49–#69; **#48 merged 2026-11-03**), in merge order

**Session 3 corrections:**
- **Conflicts:**
  - #53 × #60 (`.gitignore`) and #56 × #58 (one import line) conflict once both of a pair are merged.
  - Merge #55 → #58 → #57 → #63, which carries #56 already resolved.
- **Local fixes:** four PRs (#50, #51, #53, #62) have a fix commit ready, pushed only on the lead's go-ahead. A follow-up to #69 goes in a new stacked PR.
- **Review requests:** per-PR requests are in [REVIEW-REQUESTS-2026-11-04.md](REVIEW-REQUESTS-2026-11-04.md).

1. **Independent (any order):**
   - #49 CODEOWNERS (merge first, then apply branch protection §4);
   - #52 change policy, #54 SECURITY.md, #61 CI hardening, #62 hardened deploy, #68 env reference;
   - #48 key backup gate, #50 halt, #51 host review, #53 wallet watcher;
   - #59 v2 contract fixes, then #60 v2 deploy tool.
2. **Agent hardening stack:**
   - #55 C7 → #58 C8 (stacked on #55);
   - #56 C4, #57 C6.
3. **After #55–#58:**
   - #63 B4 harness → #64 C1 → #65 C2;
   - #63 → #66 B5 → #67 C5.
4. **After #65 and #67:** #69 C3.

**Operator decisions raised in the PRs:**

| PR | Decision |
|---|---|
| #64 | The drawdown baseline is now persistent: a cumulative 15% fall since the baseline halts until a reviewed reset. Accept, or set a re-baseline policy |
| #65 | The 45-minute cycle watchdog (or set `CYCLE_TIMEOUT_MS`) |
| #67 | **Set `COINGECKO_API_KEY` before deploying**: one price source down now fails closed |
| #58 | Check that `STACKS_API` and `STACKS_API_FALLBACKS` are https before deploying |
| #55 | Check that `journal/dlmm-failstreak.json` has integer fields before deploying |
| #62 | The first run migrates `/opt/deepstack` ownership. Run it with the agent stopped |
| #69 | Deny-mode swaps abort if Bitflow starts moving an unrecorded asset. DLMM withdraws revert if the price re-enters the range first |
| #59 | Recovery only after a write-off; two-step strategy change (no cancel; re-queue to replace) |

**Deploy order once merged:** agent changes go out together, via #62's pinned deploy, with the agent stopped and the pre-deploy checks above done. Then watch the first cycles.

## 2. Decisions required from the lead (Hillary)

| # | Decision | Notes |
|---|---|---|
| L1 | **Keep `docs/assessment/` out of the public repo** (recommended), and choose where the shared copy lives: a private GitHub repo, or encrypted archives (`.beads/review/backup-tracking.sh`) | The package describes unremediated attack paths. PRs to the public repo carry only code fixes and public-safe docs |
| L2 | Create your OpenPGP custodian key (preferably on a hardware token) and send Matt the public key; confirm the fingerprint out of band | Needed for A1 (you are custodian 2) and for the encrypted tracking backups (A8) |
| L3 | Generate your halt SSH key (`ssh-keygen -t ed25519-sk` if you have a FIDO key) and send Matt the `.pub` | A5 |
| L4 | Provide a Slack incoming-webhook URL (or another channel) for the wallet watcher, and decide where it runs (your machine, a small second host, or a scheduled job). **Not the VPS** | A4 delivery test |
| L5 | ~~Open the prepared PRs~~ **DONE 2026-11-03**: #48–#60 opened with your go-ahead; #61–#69 added since | Opened with `gh pr create` from the fork. Pushes go over SSH (the gh token lacks `workflow` scope) |
| L6 | Choose the candidate auditors to contact, and send the engagement package (`AUDIT-ENGAGEMENT-PACKAGE.md`) under NDA | C14 lead time |
| L7 | Choose counsel and send `LEGAL-BRIEFING.md` once Matt has filled in jurisdiction and facts | C16 |
| L9 | **Approve pushing the five session-3 fix commits:** `4e3d56b`→#50, `3e5c079`→#51, `3f11908`→#53, `2bce7a8`→#62 (fast-forward pushes to our fork branches; no force), and open the #69 follow-up PR (`8df4335`) | Updates PRs Matt will review |
| L8 | Do **not** take multisig key 3 (conflict: you approve v2 changes). Nominate candidates outside the team with Matt | C15, DSA-19 |

## 2a. How to do L2 and L3 (your machine; never on the VPS; never share private parts)

**L2: OpenPGP custodian key.** Preferably on a YubiKey or another OpenPGP card. On a hardware token, `gpg --card-edit` → `admin` → `generate` creates it on the device. Without one:

```bash
gpg --quick-gen-key "Hillary (DeepStack custodian)" ed25519 cert 2y
FPR=$(gpg --list-keys --with-colons "DeepStack custodian" | awk -F: '/^fpr/{print $10; exit}')
gpg --quick-add-key "$FPR" cv25519 encr 2y
gpg --armor --export "$FPR" > hillary-custodian.pub.asc   # send ONLY this file to Matt
echo "$FPR"                                               # read this out to Matt on a call
```

Back up the secret key offline (`gpg --export-secret-keys --armor "$FPR"` to an encrypted USB kept somewhere else). Losing every custodian key loses recoverability.

**Test before the real rotation:** decrypt something encrypted to you, and run the testnet rehearsal (`m1:rotate-key -- new --testnet` → `gpg -d … | npm run -s m1:key-backup-verify -- --network testnet` → `attest`).

**L3: halt SSH key.**

```bash
ssh-keygen -t ed25519-sk -C "deepstack-halt (hillary)" -f ~/.ssh/deepstack_halt   # FIDO key; else: -t ed25519
```

Send `~/.ssh/deepstack_halt.pub` to Matt, and confirm the fingerprint (`ssh-keygen -lf ~/.ssh/deepstack_halt.pub`) out of band.

## 3. Access register

Every row is to be confirmed in the A6 session. UNKNOWN means not verified.

| System | Who has access (known) | MFA | Verified? |
|---|---|---|---|
| GitHub `mattglory/deepstack` | Matt (owner/admin); Hillary (`unixwhisperer`): **pull only** (verified via API 2026-11-03) | UNKNOWN | Partly |
| GitHub gist (metrics mirror) | Matt's account; a classic PAT on the VPS | UNKNOWN | No |
| VPS root SSH | Matt (inferred) | n/a (key only) | **No** |
| VPS provider console | Matt (inferred) | UNKNOWN | **No** |
| Agent hot wallet key | VPS `.env`; formerly a browser wallet and the 24-word phrase | n/a | **No** |
| v2 testnet multisig keys | Three raw test keys (one machine) | n/a | Docs only |
| Vercel (dashboard) | Matt (inferred) | UNKNOWN | No |
| healthchecks.io | Matt (inferred) | UNKNOWN | No |
| Hiro (paid plan), CoinGecko, OpenRouter, QuickNode (if any) | Matt (inferred) | UNKNOWN | No |
| FlashStack admin key | UNKNOWN | UNKNOWN | No |
| Beads tracking DB | Hillary's laptop only | n/a | Yes |

## 4. Branch protection for Matt to apply (A3)

After adding `unixwhisperer` with write access and merging the CODEOWNERS PR:

```bash
gh api -X PUT repos/mattglory/deepstack/branches/main/protection --input - <<'JSON'
{
  "required_status_checks": { "strict": true,
    "checks": [ {"context": "test"}, {"context": "contract-test"},
                {"context": "Dependency audit"}, {"context": "CodeQL"} ] },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "required_approving_review_count": 1,
    "require_code_owner_reviews": true,
    "dismiss_stale_reviews": true,
    "require_last_push_approval": true },
  "restrictions": null,
  "required_conversation_resolution": true,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON
```

Also turn on secret scanning and push protection (Settings → Code security).

**Verification by the lead:** `gh api repos/mattglory/deepstack/branches/main/protection`, and an attempt at a direct push (expected to be refused).

The check names (`test`, `contract-test`, `Dependency audit`, `CodeQL`) were read from the check runs on `690c5b0`.

## 5. Missing access (blocks verification, not engineering)

| Access | Needed for |
|---|---|
| VPS (supervised, read-only) | A6, B1 verification, B3 restore drill, A5 drill, D-items |
| Provider console (view) | Snapshots and backups, MFA |
| GitHub write and settings (via Matt) | A3, B6 |
| A Slack or other webhook | A4 alert-delivery test |
| A funded testnet wallet held by Matt | A4 controlled testnet transfer test; testnet rehearsal of the A1 + rotation flow |

## 6. External dependencies

| Party | For | Status |
|---|---|---|
| Independent Clarity auditor | C14 | Package drafted; not contacted |
| Legal counsel | C16 | Briefing drafted; not contacted |
| Third key custodian (outside the team) | C15 | Not identified |
| FlashStack admin | C11 (de-approve the receiver) | Not asked |
| Stacks Endowment | Grant agreement text | Owed via Matt |
