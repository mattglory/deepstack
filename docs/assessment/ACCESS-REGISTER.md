# Access register (private)

**Status:** 2026-12-02. It supersedes the table in ACCESS-AND-DECISIONS.md §3 (2026-11-03). Roles are as defined in IR-RUNBOOK.md. **To confirm with Matt** means not verified. Verify the whole register in the A6 host session, then review it monthly (F2, ds-rmp.6.2).

## People

| Person | Roles | Incident contact |
|---|---|---|
| Matt | OPS (operator, server root, repo admin), OWNER, custodian 1 | Phone: to confirm with Matt |
| Hillary (`unixwhisperer`) | SEC (security lead, reviewer), custodian 2, halt-key holder (once #50 is installed) | Phone: to record |

## Systems

| System | Who has access | MFA | Verified | Notes |
|---|---|---|---|---|
| GitHub `mattglory/deepstack` | Matt: owner/admin. Hillary: **read only** (collaborator API 403, last checked 2026-12-01) | To confirm with Matt (Matt); Hillary's own: to record | Partly | `main` protected: 5 required checks, applies to admins, no force-push or deletion (API, 2026-11-27). Code-owner review: not yet (after #52). Secret scanning and push protection: to confirm with Matt |
| Hillary's fork `unixwhisperer/deepstack` | Hillary | To record | Yes | PR branches only |
| Telemetry gist `1a5267…849f` | Matt's account; a **classic PAT** on the VPS (scope covers every gist) | To confirm with Matt | No | C12: replace with a fine-grained, gist-only token on a dedicated account |
| VPS root SSH | Matt | n/a (key only) | **No** | A6 host review (#51) lists the authorised keys |
| VPS provider console | Matt | To confirm with Matt | **No** | Provider name: to record (private only) |
| Halt account `deepstack-halt` | Hillary's key, once #50 is installed | n/a | No | Not installed yet; drill to schedule |
| Agent hot key, wallet `SP33TPST13VDWXV25YS08PDYJ383597BJJYHP4YV4` | The service, VPS `.env` | n/a | Address on chain: yes | Rotated in 2026-11-11. **Whether the encrypted backup to both custodians exists and was attested for this key: to confirm with Matt** (A1, ds-rmp.1.1, DSA-01) |
| Retired key, wallet `SP23PF43T06AH0BA2XD7XYKH16GECH242S238WK60` | Holder: to confirm with Matt | n/a | Empty on chain: yes | Still v1 vault admin and receiver owner (C11). Lookalike dust target |
| Custodian 1 OpenPGP (Matt) | Matt | Hardware token? To confirm with Matt | Fingerprint received 2026-11-04 by email, **not voice-verified** | `12DC 27CE 63BC 765A F8C0 797B 9DF2 1142 DB4F 63B8` |
| Custodian 2 OpenPGP (Hillary) | Hillary | To record | To record | Fingerprint: to record |
| Owner cold address | OWNER (Matt), hardware wallet | n/a | Used 14 and 22 Oct | `SP111MNWTSXGTD0ESMV59WX4KHQA93RTV9F82EK0K`. Confirm out of band before adding it to the watcher's `OWNER_ALLOWLIST` |
| healthchecks.io | Matt | To confirm with Matt | No | The check URL is a secret (C12). Who gets the alerts: to confirm with Matt |
| Vercel (dashboard) | Matt | To confirm with Matt | No | |
| Hiro (paid API key), CoinGecko, OpenRouter | Matt | To confirm with Matt | No | Keys in the VPS `.env` |
| Wallet watcher (#53) | GitHub Action in a **private repo** (decided 2026-12-01; not set up) | — | No | Owner: Hillary; both founders get alerts; webhook as a repo secret |
| State backups (B3) | **Private GitHub repo**, age-encrypted to both founders (decided 2026-12-02; not set up) | — | No | Write-only deploy key on the VPS |
| Beads tracker | Hillary's laptop only | n/a | Yes | A8: share it (remote or GitHub mirror) |
| WhatsApp (founder channel) | Both | Device lock | — | Not for secrets |

## Open items for Matt

1. MFA status on GitHub, the provider, healthchecks.io, Vercel and the gist account.
2. Secret scanning and push protection on the repo.
3. Write access for `unixwhisperer`, needed for code-owner review to mean anything.
4. The A1 backup status for the current hot key, and the voice verification of both custodian fingerprints.
5. Who holds the retired key, and the C11 plan for its contract roles.
6. A phone number each for incidents, and who receives healthchecks.io alerts.
