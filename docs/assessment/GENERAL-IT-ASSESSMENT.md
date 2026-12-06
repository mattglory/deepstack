# General IT, identity and governance assessment

Baseline `690c5b0`, assessed 2026-11-03.

DeepStack is a two-person company with:
- one production host;
- one GitHub repository;
- a handful of SaaS accounts.

The governance it needs is small, but today almost none of it is written down. Most items below are **missing evidence** rather than confirmed failures: the controls may exist informally in the operator's head or accounts, but nobody else can verify them, and the company cannot survive their owner's absence.

## 1. Asset inventory (reconstructed; no inventory exists)

| Asset | Owner (inferred) | Location | Criticality | Documented? |
|---|---|---|---|---|
| Agent hot key `SP23PF43…WK60` | Matt | VPS `.env`; formerly a browser wallet and the 24-word phrase | **Critical** | Partly (`PILOT_DEPLOY.md`) |
| Original 24-word phrase and its backups | Matt | UNKNOWN | **Critical** (exposed; to be retired) | No |
| v2 multisig keys 1–3 (testnet: raw env keys; mainnet: planned HW wallets + offline) | Key 3 undecided | UNKNOWN | Critical (at the v2 mainnet launch) | Partly (`VAULT_V2_DESIGN.md:56-59`) |
| v2 strategy key | UNKNOWN | UNKNOWN | Critical (at launch) | No |
| VPS | Matt | Provider UNKNOWN | Critical | No (address deliberately kept out of the repo) |
| GitHub `mattglory/deepstack` + gist | Matt | github.com | High | No |
| Vercel project | Matt (inferred) | vercel.com | Medium | No |
| healthchecks.io check | Matt (inferred) | healthchecks.io | Medium | Partly |
| Hiro paid plan, CoinGecko, OpenRouter, QuickNode (if any) | Matt (inferred) | SaaS | Medium | No |
| FlashStack contracts and admin key | Matt (sister project) | Mainnet | Medium | No |
| Grant agreement (Stacks Endowment) | Matt | UNKNOWN | Medium | **Not available** (ds-7ba.19) |
| Beads tracking DB | Hillary | This laptop only (no remote) | Medium | Now documented here |
| Laptops used for signing, SSH and deploys | Each founder | UNKNOWN | High | No |

## 2. Identity and access management

| Control | Status | Notes |
|---|---|---|
| User and admin access register | **Missing** | Who has root SSH, GitHub admin, Vercel, healthchecks.io and the provider console: UNKNOWN |
| RBAC / least privilege | **Weak** | One person holds every role: author, merger, deployer, host root, key holder, signer |
| MFA | **UNKNOWN** for GitHub, Vercel, the VPS provider, the registrar and SaaS | Must be verified and enforced (hardware keys for GitHub and the provider) |
| Service accounts | The gist PAT (classic, `gist` scope, covers every gist); the healthcheck URL; API keys | No expiry tracking; PAT scope too broad |
| SSH | Key-only, **root login allowed**, ops scripts use `root@` | No per-person accounts, no audit trail of who did what |
| Cloud IAM | UNKNOWN | Provider console access and its MFA unknown |
| Credential lifecycle / rotation | Agent key rotation tooled, not run. No rotation schedule for API tokens ("no fixed schedule during the pilot", `PILOT_DEPLOY.md:30-33`; the pilot is over) | n/a |
| Privileged access management | None | n/a |
| Access reviews / offboarding | None | Relevant now that the team has grown and roles have changed (reviewer → co-founder) |
| Separation of duties | **Absent** | See [TECHNICAL-LEAD-RESPONSIBILITIES.md](TECHNICAL-LEAD-RESPONSIBILITIES.md) |

## 3. Infrastructure security

| Control | Status |
|---|---|
| OS patching | unattended-upgrades (security), documented. No reboot policy. Actual state UNKNOWN |
| Container security | N/A |
| Network segmentation | Single host; ufw SSH-only inbound; no egress filtering. The key host also runs third-party LLM, price and ticker calls |
| Firewall rules | Documented (ufw). Provider firewall UNKNOWN |
| TLS / certificates | All outbound calls use https to SaaS, but https is not enforced for operator-configured endpoints (DSA-25). Dashboard TLS is managed by Vercel |
| Endpoint security (laptops) | UNKNOWN: disk encryption, OS updates, and where signing keys live on laptops |
| Vulnerability management | Dependabot, `npm audit` and CodeQL for code. **None for the host** (no scanner, no CIS baseline) |
| Host hardening | systemd sandboxing (good). Root SSH allowed, no fail2ban, no auditd |
| Audit logging | journald only, local, default retention. No shell or session audit; no log shipping |

## 4. Policies and processes

| Policy / process | Exists? | Minimum needed now |
|---|---|---|
| Information security policy | No | One page: what is secret, where it may live, who may access it |
| Access control policy | No | An access register plus a quarterly review |
| Acceptable use | No | Rules for signing devices and keys (no browser wallets for operational keys) |
| Key management policy | Partial (rotation tool) | Generation, backup, custody, rotation triggers, signer roster |
| Incident response | No | A runbook for key compromise, oracle halt, RPC outage and a contract issue. Contacts. Severity levels |
| Change management | No (self-merge, manual deploy) | Protected `main`, review rule, deploy checklist, change log |
| Vendor / third-party risk | No | List of providers (Hiro, CoinGecko, DefiLlama, OpenRouter, Vercel, GitHub, healthchecks.io, VPS provider, Bitflow, FlashStack) with failure impact and fallback |
| Data retention | No | Journal retention; what is published |
| Business continuity | No | "If Matt is unavailable for 2 weeks" plan, and a second operator |
| Disaster recovery | No | See [DATA-AND-DISASTER-RECOVERY.md](DATA-AND-DISASTER-RECOVERY.md) |
| Vulnerability disclosure (SECURITY.md) | No | Needed before any outside deposit; desirable now (the repo is public and holds mainnet funds) |
| Documentation ownership | Implicit (Matt) | Assign an owner per document; mark v1-only and stale documents |
| Compliance | **Not assessed** (no evidence) | A legal opinion before operating a custodial vault for third parties (DSA-33) |

## 5. Assessment

The operational security of DeepStack today rests on **one person's discipline and one host's integrity**.

That has worked for an owner-capital pilot, and the operator's incident disclosure is notably honest. But it creates several problems:
- **A bus factor of one.** If the operator is unavailable, nobody else can safely stop, rotate, withdraw or recover.
- **Unverifiable controls.** MFA, access lists and backups may exist, but there is no evidence of them.
- **No separation of duties** for the actions that move money.

The minimum viable IT governance package (asset and access register, key management policy, IR runbook, change rule, vendor list) is small, a few days of work. It should precede, not follow, any external capital.
