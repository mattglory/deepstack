# DevOps and infrastructure assessment

Baseline `690c5b0`, assessed 2026-11-03.

**Access available to this assessment:**
- the repository;
- public endpoints (dashboard, gist, Hiro);
- read-only `gh` API.

**Access not available:** the VPS, Vercel, healthchecks.io, the GitHub org settings, and the cloud provider. Everything on the host is therefore **DOCUMENTED** (stated in the repo) or **UNKNOWN**, never **VERIFIED**. Working notes: [annex/A3-ops.md](annex/A3-ops.md).

## 1. Infrastructure inventory

| Component | What exists | Evidence | Status |
|---|---|---|---|
| Compute | One VPS. Provider not recorded; the docs suggest "Hetzner CX22 or DigitalOcean $6" | `PILOT_DEPLOY.md:71-73` | Provider, region and OS version **UNKNOWN** |
| Runtime | Node 22 from NodeSource, installed with `curl … \| bash` as root; TypeScript run through `tsx` (a devDependency) | `provision.sh:22-25`; unit `:39` | Documented |
| Service | systemd `deepstack-agent`, user `deepstack`, `Restart=always`, `StartLimitIntervalSec=0`, `ProtectSystem=strict`, `NoNewPrivileges`, `ProtectHome` | `deploy/deepstack-agent.service` | Unit in repo; host state UNKNOWN |
| Network | ufw: SSH inbound only. No egress filtering | `provision.sh:39-42` | Documented |
| SSH | Key-only; `PermitRootLogin prohibit-password`, so **root login with a key stays on**. No fail2ban, no 2FA, no non-root admin | `provision.sh:35-37` | Documented |
| Patching | unattended-upgrades (security only); no reboot policy | `provision.sh:44-46` | Documented |
| DNS / domains | None: the dashboard is on `*.vercel.app` | `README.md:19` | Verified |
| Dashboard hosting | Vercel static site; the live HTML is byte-identical to the repo. Deploy mechanism (CLI or git integration) and account owner UNKNOWN | live GET + diff | Verified (content) |
| Telemetry mirror | GitHub gist PATCHed every cycle with a classic `gist`-scope PAT | `publish.ts:35-67` | Verified |
| Alerting | healthchecks.io dead-man's switch (30 min period + 15 min grace) | `journal.ts:37-45` | Code verified; the check and its notification channels UNKNOWN |
| Chain data | Hiro mainnet with `HIRO_API_KEY` (paid since the 2026-09-15 quota incident); optional `STACKS_API_FALLBACKS` | `rpc.ts`; `PILOT_RESULTS.md:166-173` | Whether a fallback is configured UNKNOWN |
| Other providers | CoinGecko, DefiLlama, OpenRouter, Bitflow ticker, Bybit (paper) | `.env.example`; code | Keys configured UNKNOWN |
| Databases | None. State is JSON and JSONL files on local disk | `journal/`, `dashboard/metrics.json` | Verified (code) |
| Load balancers, CDN, containers, clusters | None (Vercel's own CDN only) | n/a | Verified absent |
| Environment separation | Network is an `.env` flag (`STACKS_NETWORK`, default testnet). **No staging or canary host.** Testnet rehearsals use the same tooling; whether on the production VPS is UNKNOWN | `wallet.ts:34-40` | Verified (no staging artefacts) |

**Current agent status (verified 2026-11-02 23:25Z):**
- Live. Last metrics sample 23:09:53Z; deployed commit `d83988b` (code matches `main`).
- 331 of 336 expected samples in the last 7 days.
- Last on-chain agent tx 2026-10-27 14:25Z; empty mempool.

## 2. Infrastructure and deployment diagram

```mermaid
flowchart LR
  subgraph Dev["Operator laptop"]
    L1[git / gh<br/>self-merge PRs]
    L2[watch.sh<br/>ssh root: status / logs / kill / sync]
    L3[local .env<br/>scp to VPS]
    L4[Vercel deploy of dashboard/<br/>mechanism UNKNOWN]
    EB[(evidence-backup/<br/>manual sync, unverified)]
  end
  subgraph GH["GitHub mattglory/deepstack (public)"]
    MAIN[main<br/>UNPROTECTED, no required review]
    CI[Actions: CI + Security<br/>npm ci, tests, audit, CodeQL<br/>NOT a deploy gate]
    DB[Dependabot weekly]
    GIST[(gist: metrics.json)]
  end
  subgraph VPS["Single VPS: hot-wallet host"]
    PROV[provision.sh<br/>curl nodesource / bash, ufw, sshd]
    INST[install.sh as root<br/>git pull main tip, rsync<br/>npm install + tests as root<br/>no restart, no rollback]
    SVC[systemd deepstack-agent<br/>--live --yes-mainnet --interval 1800]
    ENV[(.env 0600)]
    ST[(journal/*, state files,<br/>metrics.json, KILL)]
    JD[journald]
  end
  subgraph Ext["Providers"]
    HIRO[Hiro API]
    CG[CoinGecko]
    DL[DefiLlama]
    OR[OpenRouter]
    HC[healthchecks.io]
  end
  CHAIN[(Stacks mainnet)]
  VER[Vercel dashboard]
  USER[Public]

  L1 --> MAIN --> CI
  DB --> MAIN
  MAIN -- "git pull, no pin or signature" --> INST
  PROV --> INST --> SVC
  L3 -- scp --> ENV --> SVC
  SVC --> ST & JD
  SVC --> HIRO --> CHAIN
  SVC --> CG & DL & OR
  SVC -- ok/fail --> HC
  HC -. "alert channel UNKNOWN" .-> Dev
  SVC -- PATCH --> GIST
  L4 --> VER --> GIST
  USER --> VER --> HIRO
  L2 -- ssh root --> VPS
  ST -- "manual sync" --> EB
```

## 3. Infrastructure as Code and reproducibility

| Item | Status |
|---|---|
| Terraform / OpenTofu / Pulumi | **None** |
| Ansible / cloud-init | **None**: two imperative bash scripts (`provision.sh`, `install.sh`) |
| Docker / Compose / Kubernetes | **None** |
| Vercel config | None in the repo (`.vercel` is gitignored) |
| Secrets management | A plaintext `.env` delivered by `scp`. No vault, KMS, HSM or remote signer |
| Configuration reference | **About 60 environment variables the code reads are absent from `.env.example`**, including the live-critical `DLMM_LIVE`, `DLMM_OBSERVE_PAIR`, `DLMM_PIN_HALF_WIDTH`, `DLMM_MAX_TARGET_USD`, `HIRO_API_KEY`, `OWNER_WITHDRAW_ADDRESSES`, `STX_FEE_RESERVE` and `MAX_POOL_SHARE_BPS` |
| Fresh-host rebuild | **Not reproducible from the repo alone.** Known defect: `install.sh` never creates `/opt/deepstack/journal`, but the unit requires it in `ReadWritePaths`; systemd refuses to start without it (226/NAMESPACE). Tracked as ds-7ba.23; it works only if the documented observe-mode rehearsal runs first |

**Verdict:** the software can be reinstalled. The **production configuration cannot** be rebuilt from the repo.

## 4. CI/CD

| Control | Status | Evidence |
|---|---|---|
| Build and test on PR and on push to `main` | **Yes**: `npm ci`, typecheck, unit tests, Clarinet tests | `.github/workflows/ci.yml` |
| Dependency scanning | `npm audit --audit-level=high` on PRs, pushes and weekly; Dependabot weekly | `security.yml`, `dependabot.yml` |
| SAST | CodeQL JS/TS | `security.yml` |
| Secret scanning in CI | **No** (gitleaks/trufflehog absent; GitHub secret scanning status UNKNOWN) | n/a |
| Container scanning | N/A (no containers) | n/a |
| Action pinning | By major tag (`@v7`, `@v4`), **not by SHA** | workflows |
| Workflow token permissions | `ci.yml` has **no `permissions:` block** | `ci.yml` |
| Branch protection / rulesets | **None**: `protected: false`, rulesets `[]` | `gh api` |
| Required reviews | **None**: 46 merged PRs, `reviewDecision` empty on all; self-merged, often within minutes (19 on 2026-10-27) | `gh pr list` |
| Signed commits | Author commits unsigned | `git log --format=%G?` |
| Artifact management | **None**: production runs from source via `tsx` | unit file |
| Deployment automation | **Manual**: root runs `install.sh` on the VPS | `install.sh` |
| Deploy gate | **CI is not a gate.** `install.sh` deploys the tip of `main` whatever its CI status | `install.sh:21` |
| Approval mechanism | **None.** One person writes, merges and deploys | n/a |
| Rollback | **None documented or scripted**. No previous release directory is kept | n/a |
| Post-deploy restart | `install.sh` does **not** restart the service, so the old code keeps running until a manual restart | `install.sh:46-48` |
| Deploy traceability | **Yes**: `.deployed-commit` is stamped and published in metrics and the dashboard footer | `install.sh:37` |

**Supply-chain exposure on the hot-wallet host (DSA-03):**
- `install.sh` runs as root;
- it `git pull`s unsigned `main`;
- it runs `npm install`, not `npm ci`, so the lockfile is not enforced;
- esbuild's postinstall runs as root;
- the test suite runs as root in `/opt/deepstack` next to the live `.env`.

So anyone who can push to `main` (a compromised maintainer account or token, or a merged malicious PR), or who compromises an npm package in the tree, gets root on the host at the next install. That gives them the key.

## 5. Reliability and observability

| Capability | Status | Evidence / gap |
|---|---|---|
| Centralised logging | **No**: journald on the host only, default retention | unit `:42-44` |
| Decision journal | Yes: daily JSONL, never rotated; write failures only warn | `journal.ts` |
| Metrics | `metrics.json` (2000 samples ≈ 41 days), mirrored to the gist | `metrics.ts:55` |
| Distributed tracing | N/A (single process) | n/a |
| Liveness alerting | Yes: healthchecks.io (alert after ~45 min of silence; `/fail` on a cycle exception, a DLMM or flash failure, or a publish failure) | `agent-cli.ts:867-889` |
| Alerting on funds movement | **None**: no independent on-chain watcher for outgoing transfers the agent did not originate | n/a |
| Alerting on safety events | **None** for safety halts, KILL engaged, XYK broadcast aborts, `--max-trades` reached, low fee reserve, disk full, or journal write failure | `agent-cli.ts:263-275,902` |
| Alert routing / escalation | healthchecks.io integrations UNKNOWN; no on-call, no second operator | `PILOT_DEPLOY.md:149` |
| Health checks | Dead-man's switch only; no external probe of the dashboard | n/a |
| Capacity / resource monitoring | None (disk, memory, RPC quota) | n/a |
| Cycle watchdog | **None**: the hot-path read and the OpenRouter call have no timeout, so a hang stalls the cycle until the dead-man's switch fires (~45 min) | `stacks.ts:61-68`; `ai/tune.ts:63` |
| Incident response | No runbook for compromise, oracle halt, RPC outage or token expiry. A 2026-09-21 failure loop ran ~7 h "before a human noticed from logs alone" | `agent-cli.ts:872-874` |
| Disaster recovery | **None documented**. See [DATA-AND-DISASTER-RECOVERY.md](DATA-AND-DISASTER-RECOVERY.md) | n/a |

**Documented incidents:** 2026-08-21, 08-28, 09-11, 09-15, 09-21, 09-28, 09-29, the pre-10-27 KILL-removal deploy bug, and 10-27. The list with sources is in annex A3 §D. Incident handling has been good after the fact: each incident is disclosed and fixed. **Detection, however, has repeatedly depended on a human reading logs.**

**Can the team detect, investigate and recover from failures?**
- **Detect:** a dead process, yes; a misbehaving or compromised one, no.
- **Investigate:** yes, while the VPS is intact (journal plus journald).
- **Recover:** from a process failure, yes (systemd). From host loss, only if the key and state are backed up elsewhere, which is not documented.

## 6. Recommendations (priority order)

1. **Before the key rotation:** decide and document an off-host backup and custody for the new key (DSA-01).
2. Protect `main`: require CI to pass and one review by someone other than the author. Enable secret scanning.
3. Change the deploy so it:
   - checks out a pinned, CI-green commit or signed tag;
   - builds as an unprivileged user in a build directory with `npm ci --ignore-scripts` (or compiles to `dist/` and runs plain `node`);
   - never runs tests next to `.env`;
   - keeps the previous release for rollback;
   - restarts explicitly;
   - creates `journal/`.
4. Add an independent on-chain watcher on the agent wallet (and later the v2 vault) that alerts on any outgoing transfer the agent did not originate. Alert on KILL, safety halts, XYK aborts and the trade cap. Verify the healthchecks.io notification channels with a test alert.
5. Write the full environment-variable reference and keep a sanitized copy of the production `.env` structure (names, not values).
6. Make the host reproducible: cloud-init or Ansible for `provision.sh`; a runbook for "rebuild from zero" that has been exercised once on a scratch VM.
7. Disable root SSH login; use a named admin user plus sudo; consider an SSH certificate authority or a hardware-backed key; add fail2ban.
8. Pin actions by SHA and add `permissions: contents: read` to `ci.yml`.
