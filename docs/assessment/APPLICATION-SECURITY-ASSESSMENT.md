# Application security assessment

Baseline `690c5b0`, assessed 2026-11-03.

**Scope:**
- the off-chain agent (`src/`);
- the operator CLIs;
- the dashboard;
- deploy scripts and dependencies;
- the full git history (253 commits, all refs).

**Method:** static, read-only. Nothing was signed or broadcast, and no secret value was printed. The detailed register is in [annex/A4-appsec.md](annex/A4-appsec.md).

**Headline:**
- There is **no confirmed way to steal the key or drain the wallet from outside the host.** Key handling in code is sound.
- The real exposure is **reaching the host**, through the deploy pipeline or SSH, and the agent's **trust in its data providers**. The provider issues are bounded by the per-trade caps.

## 1. Attack surface

DeepStack has no inbound network service: no `listen` or `createServer` anywhere in `src/`, and the firewall allows SSH only. The attack surface is therefore:

1. **The host:** SSH, the deploy pipeline, and the supply chain.
2. **Outbound data the agent trusts:** Hiro, CoinGecko, DefiLlama, OpenRouter.
3. **Transactions the agent signs:** post-conditions, min-outs and token identity.
4. **The dashboard's data source:** the gist.

## 2. Classic web application checklist

| Control | Applicability | Assessment |
|---|---|---|
| Authentication / authorization | N/A to the app | No inbound service. Authorization is on-chain (keys) plus SSH access to the host |
| Session management | N/A | No sessions |
| Password / account recovery | N/A | No accounts. *Key* recovery is the real issue (DSA-01) |
| API security | N/A inbound | Outbound API trust is covered in §3 |
| Input validation | CLIs and state files | CLI amounts are checked to be > 0; principals go through `Cl.principal`. Corrupt **state files fail open** for the circuit breakers (DSA-13) |
| SQL injection | N/A | No database |
| XSS | Dashboard | **No exploitable XSS found**: gist values go through `fmt()`, `textContent` or regex validation. But the safety depends on every future edit keeping that discipline. No CSP |
| CSRF | N/A | No state-changing endpoints |
| SSRF | N/A | Outbound URLs are constants or operator `.env` |
| CORS | N/A for the agent | The dashboard relies on Hiro and GitHub raw CORS |
| Rate limiting | Outbound only | Hiro key and RPC failover handle provider limits. Per-tick RPC load is high (DLMM position ~2 calls per bin) |
| File uploads | N/A | n/a |
| Business-logic vulnerabilities | **Yes**: the core risk | §3 |
| Data protection / privacy | Low | No personal data. The OpenRouter prompt reveals inventory size (minor) |

## 3. Findings

All severities assume the current caps: 50 STX or 0.0015 sBTC per XYK swap, DLMM ≤ $250 by default, `--max-trades 60` per process.

| ID | DSA | Finding | Type | Sev. |
|---|---|---|---|---|
| F-05 | DSA-03 | Root `install.sh` pulls unsigned `main`, runs `npm install` (not `ci`) with install scripts, and runs the test suite as root next to the live `.env`. Production runs devDependencies (`tsx`, esbuild) | Confirmed | **High** (rated Medium by the module reviewer; raised here because the result is the key) |
| F-01 | DSA-09 | Allow-mode post-conditions cap only the asset being sent. Other wallet assets rest on trusting the called contracts. The DLMM withdraw has zero post-conditions and min-out = 1 | Potential | Medium |
| F-02 | DSA-10 | DLMM token principals, names and decimals come from the RPC and flow into trait arguments, caps and USD sizing. No pinned allow-list on the recenter path | Potential | Medium |
| F-03 | DSA-11 | XYK min-out comes from the RPC quote only. Single oracle with no staleness check. DLMM open and withdraw are not reference-checked | Potential | Medium |
| F-10 | DSA-21 | The dashboard takes its displayed wallet(s) and freshness from the gist. Whoever holds the gist PAT can fabricate P&L and redirect the "on-chain" panel | Potential | Medium (integrity) |
| F-04 | DSA-12 | The AI "can only tighten risk" claim is **false**: the model can raise slippage from 100 to 300 bps and narrow the band when there is no vol history. NaN passes the clamp. No timeout on the OpenRouter call | Confirmed | Low |
| F-07 | DSA-13 | Circuit-breaker state files reset to 0 (re-arm) on corruption. Writes are non-atomic. A corrupt `metrics.json` silently starts fresh | Confirmed | Low |
| F-08 | DSA-07 | XYK `--max-trades` ceiling and the drawdown baseline are in memory and reset on every restart | Confirmed | Medium (combined) |
| F-09 | DSA-25 | RPC URLs, including any token in the URL, are logged. The Hiro host match is a loose regex. No https enforcement | Confirmed | Low |
| F-13 | DSA-26 | The DLMM agent path signs for mainnet regardless of `STACKS_NETWORK` | Confirmed | Low |
| F-14 | DSA-26 | `vault-v2-cli` signs every call in Allow mode with no post-conditions, mainnet included | Confirmed | Low |
| F-16 | DSA-27 | KILL is cwd-relative, checked once per cycle (not between the steps of a recenter), and `existsSync` fails open on EACCES. `dlmm-recenter-cli` and `presplit-cli` broadcast from the agent wallet without requiring KILL | Confirmed | Low |
| F-12 | DSA-28 | `.env` permissions are never enforced by code. The key stays in `process.env` for the process lifetime. "Shred" is ineffective on journaling filesystems, SSDs and snapshots | Confirmed (hardening) | Low |
| F-06 | DSA-24 | Actions pinned by tag; no `permissions:` block in `ci.yml`; no secret scanner | Confirmed | Low |
| F-18 | DSA-29 | **No real secret found in git history.** `clarinet/settings/Devnet.toml` carries devnet mnemonics that are not Clarinet's public defaults; whether their mainnet addresses were ever funded is unverified | Info / missing evidence | Info |
| F-20 | DSA-29 | Classic `gist`-scope PAT covers every gist on the account. `HEALTHCHECK_URL` is a bearer capability (spoofed "ok" pings mask an outage) | Confirmed | Low |

## 4. Controls verified as working

- **Key handling:** the key is never logged, never committed, and library errors don't echo it (grep of all `console.*` and journal writes).
- **Fees:** fixed constants, never derived from an API.
- **Amount caps** per trade and per position, plus pool-share caps.
- **Nonce safety:** mempool-aware and fail-closed, on every autonomous path.
- **Oracle gate:** fails closed when the reference price is missing.
- **Rotation CLI:**
  - Deny mode with exact `willSendEq` per asset;
  - typed confirmation of the new address;
  - refuses unless KILL is set and the service is stopped;
  - `switch` refuses until the old wallet is drained.
- **Owner withdraw:** destination allow-list, reserve check, typed confirmation.
- **Multisig CLI:** function allow-list, Deny-only, decoded review before signing, typed confirmation for principal changes.
- **systemd sandboxing** is in place.
- **Supply-chain hygiene:** Dependabot, CodeQL and `npm audit`, with a small runtime dependency tree (two `@stacks` packages, ~30 transitive).

## 5. Priorities

1. Close the host path first, ahead of every other item in this list: the deploy pipeline (DSA-03), root SSH and branch protection (DSA-04/28).
2. Pin the DLMM token identities and add explicit "sends ≤ 0" post-conditions for non-input assets on every autonomous call, including the DLMM withdraw (DSA-09/10).
3. Floor every min-out by the external reference. Add a staleness check and a second price source. Reference-check the DLMM open and withdraw (DSA-11).
4. Make the AI slippage one-directional (`min(base, ai)`), reject non-finite values, add a timeout, and correct the README claim (DSA-12).
5. Make state writes atomic and breaker files fail closed. Persist the XYK trade count and the drawdown baseline (DSA-07/13).
6. Make the dashboard hardcode the wallet set (or verify migrations on chain), clamp `updated` to ≤ now, and add a CSP (DSA-21).
