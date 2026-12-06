> Annex to the 2026-11-03 assessment. Working notes from a read-only discovery pass at `690c5b0`. Findings here are consolidated, verified and ranked in [../RISK-REGISTER.md](../RISK-REGISTER.md); where they differ, the register wins. Paths under `scratchpad/` are local evidence copied to `.beads/review/assessment-2026-11-03/` (git-excluded).

# DeepStack off-chain agent: application-security review (read-only)

- Repo: /home/unixx/Desktop/Workspace/Matt/deepstack, HEAD 690c5b0 (2026-11-01). Reviewed 2026-11-03.
- Scope: src/ (m1, m2, ai), deploy/, dashboard/, .github/, package.json + lockfile, .agents/, git history (253 commits, all refs).
- Method: static reading plus read-only local tools (grep, `git log -G/-p` with values classified but never printed, `npm ls --all`, a node_modules install-script scan). Nothing was signed, broadcast or modified. No CLI was run with --live.
- Labels: **CONFIRMED** means the code shows the weakness as described. **POTENTIAL** means the weakness is real only if a stated precondition holds (usually a compromised RPC, an upstream account, or on-chain behaviour I could not verify). **MISSING EVIDENCE** means I could not establish it from the repo. **Info/Positive** items are hardening notes or controls that were checked and hold.
- How much the severities mean: by default every autonomous trade is capped (50 STX or 0.0015 sBTC per XYK swap, DLMM ≤ $250 by default, flash ≤ 150 STX, `--max-trades 60`). Most findings below are therefore "bounded loss" or "integrity" issues, not "drain the wallet" issues. The exceptions are the ones that reach the key itself: supply chain (F-05) and host compromise.

## Summary table

| ID | Title | Label | Severity |
|---|---|---|---|
| F-01 | Autonomous writes use PostConditionMode.Allow and cap only the input leg; other wallet assets are unprotected; the DLMM withdraw has zero post-conditions | POTENTIAL | Medium |
| F-02 | DLMM token principals, asset names and decimals come from RPC with no allow-list, and flow into trait args, input caps and USD pricing | POTENTIAL | Medium |
| F-03 | XYK min-out comes only from an RPC quote; the oracle has a single source, a 5% band and no staleness check; the DLMM open/withdraw trigger has no independent price check | POTENTIAL | Medium |
| F-04 | The claim that the AI "can only tighten risk" is false for slippage (and for the band when there is no vol history); NaN slips through clamp; no timeout | CONFIRMED | Low |
| F-05 | Deploy supply chain: root `git pull` of unsigned main, `npm install` (not ci), test suite run as root on the hot-wallet host, tsx/esbuild plus all devDeps in production | CONFIRMED | Medium |
| F-06 | CI: actions pinned by tag not SHA, no top-level `permissions:` in ci.yml | CONFIRMED | Low |
| F-07 | Circuit-breaker state files fail OPEN on corrupt/unreadable files and use non-atomic writes | CONFIRMED | Low |
| F-08 | XYK `--max-trades` lifetime ceiling is in memory only and resets on every restart (Restart=always) | CONFIRMED | Low |
| F-09 | RPC URLs (QuickNode token in URL) are written to journald and the decision journal; Hiro key host match is a loose regex; no https enforcement | CONFIRMED | Low |
| F-10 | Dashboard trusts the gist for which wallet it shows and for freshness; no integrity protection on public performance claims | POTENTIAL | Medium (integrity) |
| F-11 | Dashboard XSS / CSP / SRI | Info (no XSS found) / MISSING EVIDENCE (CSP headers) | Info |
| F-12 | Key at rest and in memory; backups; "shred" | CONFIRMED (hardening) | Low |
| F-13 | Network/chain-id handling; the DLMM agent path signs mainnet regardless of STACKS_NETWORK | CONFIRMED | Low |
| F-14 | vault-v2-cli signs every contract call (including mainnet deposit) in Allow mode with no post-conditions | CONFIRMED | Low |
| F-15 | Multisig CLI: strong controls; fee not capped at sign time | Info | Info |
| F-16 | KILL switch semantics (cwd-relative, checked once per cycle, existsSync fails open on error) | CONFIRMED (hardening) | Low |
| F-17 | DLMM recenter withdraw uses minX/minY = 1 (documented accepted risk) | CONFIRMED (accepted) | Low |
| F-18 | Secrets in git history | No real secret found; devnet mnemonics are committed | Info / MISSING EVIDENCE |
| F-19 | `.agents/skills/clarity-audit` and `skills-lock.json` | Info | Info |
| F-20 | Ops script / privacy nits (root SSH, `$*` in watch.sh, data sent to OpenRouter, healthcheck URL is a capability) | Info | Info |
| F-21 | Controls verified as working (fee caps, nonce safety, oracle fail-closed, rotation flow, no key logging) | Positive | n/a |
| F-22 | Classic web-appsec checklist (authn/z, sessions, CSRF, SSRF, CORS, rate limiting, uploads) | N/A, with justification | n/a |

---

## Findings register

### F-01: Allow-mode post-conditions cap only the input leg; DLMM withdraw has none
- **Label / severity:** POTENTIAL / Medium
- **Evidence:**
  - `src/m1/actions.ts:73` `const MODE = PostConditionMode.Allow;` and `:101`. Each XYK call gets only `willSendLte` on the asset(s) being sent (`:65-69`, `:140`, `:171`, `:196`, `:222`). Example: `swap-y-for-x` caps STX only, so in Allow mode the transaction may also move the wallet's sBTC, USDCx or LP tokens without breaking any post-condition.
  - `src/m1/dlmm-execute.ts:21,73`: Allow mode for all DLMM router writes. `:61` exempts `allowNoInputCaps`.
  - `src/m1/dlmm-recenter-exec.ts:476`: withdraw broadcast with `allowNoInputCaps: true`, so Allow mode with **zero** post-conditions.
  - `src/m2/flash-rebalance-exec.ts:133-134`: Allow mode with a single STX cap (sBTC/USDCx/LP not covered).
- **Impact:** The wallet's protection against any asset other than the input leg rests entirely on the called contracts (Bitflow xyk-core, DLMM router/pool/core, token contracts, FlashStack core, and in F-02 possibly RPC-supplied token contracts) behaving as expected. A malicious or upgraded contract in the call graph, or a substituted trait (F-02), could move non-capped assets. The called principals are hardcoded (`contracts.ts:38-55`, `dlmm-write.ts:15-21`, `flash-rebalance-exec.ts:19`), which is the main mitigation, hence POTENTIAL.
- **Recommendation:** Keep Allow mode if Deny is impractical, but add explicit "sends ≤ 0" post-conditions for every other asset the wallet holds (sBTC, USDCx, XYK LP, STX where it is not an input) on every autonomous call, the DLMM withdraw included. This costs little and turns "trust the contracts" into "bounded by the transaction".

### F-02: DLMM token identity comes from RPC
- **Label / severity:** POTENTIAL / Medium
- **Evidence:**
  - `src/m1/dlmm-read.ts:229-231`: `xToken`, `yToken` and `coreAddress` are taken from the `get-pool-for-swap` read-only result fetched via `withRpc` (STACKS_API plus fallbacks).
  - `src/m1/dlmm-recenter-exec.ts:350` calls `resolveToken(st.xToken / st.yToken)`. `:114-123` takes the asset name from `/v2/contracts/interface` and decimals from `get-decimals`, both via RPC, with a default of 6 on failure.
  - These values become the trait arguments (`:292`, `:474`, `:559`) and the input-cap post-condition targets (`:296-300`, `:560`).
  - `priceOfToken` (`:153-158`) classifies tokens by regex on RPC-supplied names (`/usdc|usdh|usda|susd/` gives $1, `/sbtc/` gives BTC price), which drives USD sizing.
  - There is no equality check against a pinned pair definition in the recenter path. Only the valuation path checks this (`agent-cli.ts:182-185`).
- **Impact:** A malicious or compromised RPC (including a fallback in `STACKS_API_FALLBACKS`, or plain http) could substitute a token principal or decimals. Results range from mis-sizing (decimals off by 10^n against the USD cap) to passing an attacker contract as a trait, which in Allow mode (F-01) runs with `tx-sender` = the agent. Whether the Bitflow router/pool rejects traits that do not match its stored tokens is **MISSING EVIDENCE** (on-chain code was not reviewed here). If it does, the trait substitution part is mitigated, but the decimals/pricing part is not.
- **Recommendation:** Pin `xToken`, `yToken`, asset names and decimals per pool in `DLMM_POOLS`, and refuse to proceed (skip the cycle) if the RPC-reported values differ. Do the same for `coreAddress`.

### F-03: Price/quote trust (XYK min-out, oracle robustness, DLMM trigger)
- **Label / severity:** POTENTIAL / Medium
- **Evidence:**
  - XYK min-out comes only from the on-chain quote read via RPC: `src/m1/quotes.ts:18-56` (`get-dy`/`get-dx`/`get-dlp`), `:87-96` (withdraw from `get-pool`), applied in `actions.ts:131-133,163-164,188-189,213-215`. The quote is not compared with the external reference.
  - The oracle gate compares the pool mid (also from RPC) with CoinGecko: `src/m1/safety.ts:30-55,93-104`. Single source. Band 500 bps (`:64`). `simple/price` is requested without `include_last_updated_at`, so there is no staleness check. Fail-closed on a missing price (`:93-94`): good.
  - DLMM: the safety gate the DLMM path uses is the **XYK pair's** oracle result (`agent-cli.ts:755-766,816-821`), not a check of the DLMM pool's own price. The DLMM `open` add (`dlmm-recenter-exec.ts:447` → `executeAdd`, `:251-307`) and the recenter **withdraw** (`:466-479`) run before any DLMM-pool vs reference divergence check. Only the re-add swap/add path checks divergence (`dlmm-recenter.ts:352-354` via `readdPending`, fail-closed). DLMM reference prices come from a single source, coins.llama.fi (`dlmm-recenter-exec.ts:138-150`).
- **Impact:**
  - (a) An attacker who controls an RPC response can return a mid consistent with CoinGecko but a deflated quote, which loosens `min-dy`/`min-dx` and lets the swap be sandwiched on chain (bounded by the per-trade cap).
  - (b) Someone who moves the DLMM pool's active bin on chain can trigger an agent withdraw at a manipulated state. The re-add then waits (good), but capital sits idle and gas is spent. The `open` path deposits around the manipulated bin with no reference check.
  - (c) A single oracle with no staleness check means a stale or wrong CoinGecko value is trusted within ±5%.
- **Recommendation:** Floor every min-out by the external reference, as `nextReaddStep` already does (`dlmm-recenter.ts:364-366`, using max(pool, ref)). Add a DLMM-pool vs reference divergence check before `open` and before the recenter withdraw. Request `include_last_updated_at` and reject stale prices. Consider a second independent source (CoinGecko + DefiLlama median) with fail-closed on disagreement. Require `https://` for STACKS_API and the fallbacks.

### F-04: AI layer
- **Label / severity:** CONFIRMED / Low
- **Evidence (`src/m1/ai/tune.ts`):**
  - Outputs are clamped: targetY 0.3–0.7, band 100–2000 bps, slippage 10–300 bps (`:78-82`). Caps are kept from `base` (`:77`), and the LLM never builds transactions.
  - **The "can only tighten" claim is false for slippage.** The default is 100 bps (`agent.ts:57`) and the model can raise it to 300 bps. That value is applied to live XYK swaps (`agent-cli.ts:404-409` → `actions.ts:130,162,187,212`).
  - The band can be narrowed to 100 bps, and that stays in force whenever there is no vol history (`agent-cli.ts:604-610`).
  - `targetYFraction` is always overwritten by `applyAllocation` (`agent-cli.ts:619-634`, `allocation.ts:78-84`). The regime → allocation mapping really can only tighten (`agent-cli.ts:721-725`).
  - `clamp` does not handle NaN: `Math.max(lo, Math.min(hi, NaN))` is NaN, so `{"slippageBps":"abc"}` yields NaN. That later throws in `minusSlippage` (`quotes.ts:99-100`, `BigInt(NaN)`), so it fails closed by accident.
  - No timeout on the OpenRouter `fetch` (`tune.ts:63-71`). A hung response stalls the whole tick (`agent-cli.ts:709`) until the dead-man's switch fires.
  - Prompt-injection surface: none found. The prompt contains only numbers formatted with `toFixed` (`:57-58`). No ticker/API text, no on-chain strings.
  - The model alias floats (`~anthropic/claude-sonnet-latest`, `:47`), and OpenRouter is an additional trusted party.
- **Impact:** A compromised or misbehaving model or OpenRouter account can triple slippage tolerance on capped swaps and increase churn. The loss is bounded.
- **Recommendation:** Make slippage one-directional (`min(base, ai)`). Reject non-finite values (`Number.isFinite`) before clamping. Add `AbortSignal.timeout`. Correct the documentation claim.

### F-05: Deploy and supply chain
- **Label / severity:** CONFIRMED / Medium
- **Evidence:**
  - `deploy/install.sh:13,21`: as root, `git pull --ff-only` / clone of `https://github.com/mattglory/deepstack.git` main. No signed-tag or commit-signature verification and no pinned reviewed commit.
  - `:41` uses `npm install --no-fund --no-audit`, not `npm ci`, as root.
  - `:42-43` run `npm test` and `npm run typecheck` **as root in /opt/deepstack, where the live `.env` is present**. Tests do not load `.env` today (checked), but any test/dep code runs with root access to the key.
  - `:44` `chown -R deepstack` over the whole app, so the service user owns its own code. This is mitigated at runtime by `ProtectSystem=strict` plus `ReadWritePaths` (`deploy/deepstack-agent.service:47-58`).
  - Production runs TypeScript through `node --import tsx` (`deepstack-agent.service:37`). tsx is a **devDependency** (`package.json`), so all devDeps are installed in prod, including `esbuild@0.28.2` with `postinstall: node install.js`. That is the only install script in the tree (scan of node_modules; lockfile `hasInstallScript` only for esbuild and optional fsevents). `prepare` scripts in c32check, cross-fetch, jsontokens, node-fetch and zone-file do not run for registry installs.
  - Runtime deps are small: `@stacks/transactions@7.6.0`, `@stacks/wallet-sdk@7.6.0` plus about 30 transitive packages. Lockfile v3, 83 integrity hashes, all resolved from registry.npmjs.org.
  - `provision.sh:23` pipes NodeSource `setup_22.x` to bash as root (common practice, but still a trust point).
- **Impact:** Anyone who can push to main (a compromised maintainer GitHub account or token, a malicious merged PR) or compromise an npm package in the tree gets code execution as root on the hot-wallet host at the next `install.sh`, which means the key.
- **Recommendation:** Deploy a specific reviewed commit or signed tag (verify with `git verify-tag` / `verify-commit`). Use `npm ci --omit=dev --ignore-scripts` against a compiled `dist/` (tsc) and run plain `node dist/...`. Run tests in CI or as an unprivileged user without `.env`, not as root on the box. Keep `.env` root-owned and readable only by the service user (or use systemd `LoadCredential=`).

### F-06: CI hardening
- **Label / severity:** CONFIRMED / Low
- **Evidence:** `.github/workflows/ci.yml` and `security.yml` use `actions/checkout@v7`, `setup-node@v7` and `codeql-action@v4` (tags, not SHAs). `ci.yml` has no `permissions:` block (security.yml scopes CodeQL correctly). Positives: Dependabot for npm (root and clarinet) and github-actions (`.github/dependabot.yml`), `npm audit --audit-level=high` weekly plus on PRs, CodeQL JS/TS, and `npm ci` in CI.
- **Recommendation:** Pin actions by SHA (Dependabot will keep them current), add `permissions: contents: read` to ci.yml, and add a secret scanner (gitleaks/trufflehog) job.

### F-07: Fail-open state files
- **Label / severity:** CONFIRMED / Low
- **Evidence:**
  - `src/m1/dlmm-failstreak-state.ts:18-27` and `src/m1/flash-failstreak-state.ts:18-26`: any read or parse error returns `{failStreak: 0, ...}`, which **re-arms** broadcasting that the breaker had stopped "until a human clears it".
  - Saves are plain `writeFileSync`, not tmp+rename (`dlmm-failstreak-state.ts:29-35`), and errors are swallowed, so a crash mid-write or a full disk produces a corrupt or stale file and the counter resets on restart.
  - `src/m1/metrics.ts:146-153`: a corrupt `metrics.json` starts fresh and overwrites history. That resets vol history, so the band falls back to the AI value (F-04), and resets the drawdown peak (`currentDrawdown`, `:185-193`).
  - `capital-flows` corrupt gives `[]`, which overstates drawdown (fail-closed direction).
  - `dlmm-pending-state.ts:29-41`: corrupt pending re-add gives null. Tokens stay idle in the wallet (safe, but silent).
  - `experiment.ts:47-52`: corrupt gives a fresh experiment state.
- **Recommendation:** Atomic writes everywhere (the pattern already exists in `metrics.ts:231-232` and `rotate-key-cli.ts:103-108`). If a breaker file exists but cannot be parsed, treat it as tripped (fail closed) and alert.

### F-08: XYK trade ceiling resets on restart
- **Label / severity:** CONFIRMED / Low
- **Evidence:** `src/m1/agent-cli.ts:652` `let trades = 0;` is used by `xykLiveGate` (`agent.ts:303-305`, `agent-cli.ts:768`). The unit has `Restart=always`, `StartLimitIntervalSec=0` (`deepstack-agent.service:20,40-41`). The DLMM and flash counters were deliberately persisted for exactly this reason (`agent-cli.ts:657-667`); XYK was not.
- **Impact:** A crash loop or repeated restarts allow more than 60 lifetime XYK trades. Each trade is still capped.
- **Recommendation:** Persist the XYK trade count the same way.

### F-09: Endpoint secrets in logs; loose Hiro host match
- **Label / severity:** CONFIRMED / Low
- **Evidence:**
  - `.env.example:43-46` documents QuickNode fallbacks with the "token in the URL".
  - `src/m1/rpc.ts:87` `console.warn(... switched to ${eps[idx]})` (journald) and `:59,85` timeout errors contain the full URL. They become `lastErr` and are journalled as `cycle-error` (`agent-cli.ts:887-888`) and sent to stdout.
  - `rpc.ts:21` `/(^|\.)hiro\.so\b/` also matches `https://api.hiro.so.attacker.tld` or a `.hiro.so` path/query, so `HIRO_API_KEY` could be sent to a non-Hiro host. This needs an operator misconfiguration.
  - No scheme validation on STACKS_API / fallbacks (`config.ts:5`, `rpc.ts:41-47`).
- **Recommendation:** Redact URL paths and queries when logging endpoints. Match the Hiro host with `new URL(base).hostname.endsWith(".hiro.so")`. Reject non-https endpoints.

### F-10: Integrity of public performance claims (dashboard and gist)
- **Label / severity:** POTENTIAL / Medium (integrity, not funds)
- **Evidence:**
  - `dashboard/index.html:163` uses the gist raw URL (public by design; not a secret).
  - `:606-612` picks whichever copy has the newer **self-reported** `updated`. A tampered copy with a future timestamp always wins.
  - `:483` `wallets = agentWallets(m, CFG.wallet)` and `dashboard/pnl-math.js:98-110`: the **current wallet address and history wallets are taken from gist data**. They are regex-validated as Stacks addresses, but not checked against `CFG.wallet` or on chain. So the "independently verifiable on-chain" panel (`:613-633`) can be pointed at any address.
  - The writer credential is `METRICS_GIST_TOKEN` on the VPS (`src/m1/publish.ts:36-58`). A classic PAT with `gist` scope can edit every gist on the account.
  - Nothing is signed.
- **Impact:** Anyone with the gist token (VPS compromise, leaked token) or the GitHub account can fabricate the dashboard's P&L/uptime and redirect the on-chain activity view to a different wallet.
- **Recommendation:** Hardcode the full wallet list in the HTML, or accept a migration only if it is also present in the same-origin copy or verifiable on chain (the migration txids are recorded; check that they are transfers from the old wallet to the new one). Clamp `updated` to ≤ now. Optionally sign `metrics.json` with a key that is not on the VPS, or publish a hash on chain. Use a fine-grained token restricted to a dedicated account.

### F-11: Dashboard XSS / CSP / SRI
- **Label / severity:** Info (no exploitable XSS found) / MISSING EVIDENCE (response headers)
- **Evidence:**
  - `innerHTML` is used heavily (`index.html:279-361,394-448,473-554,572-592,634`). Every gist-derived value reaching those sinks goes through `fmt()` (`Number→toLocaleString`), arithmetic (SVG coordinates), `Date` formatting, or `textContent` (`:545` deployedCommit). Addresses are regex-validated (`pnl-math.js:99-100`).
  - The one raw string from Hiro (`t.tx_status`, `:360`) and `t.tx_id` (`:361`) come from api.mainnet.hiro.so, not the gist. Function names are filtered against `CFG.actions`.
  - No third-party scripts or CDNs: only `./pnl-math.js` and `fetch` to Hiro and the gist. SRI is therefore N/A.
  - No `<meta http-equiv="Content-Security-Policy">`. No vercel.json/_headers in the repo, so the deployed headers are unknown.
- **Recommendation:** Add a CSP (`default-src 'self'; connect-src https://api.mainnet.hiro.so https://gist.githubusercontent.com; script-src 'self' 'sha256-…'`) via a meta tag or the host config. Prefer `textContent`/DOM building for any future string fields, because the current safety depends on every future edit keeping `fmt()` in place.

### F-12: Key handling (at rest, in memory, backups)
- **Label / severity:** CONFIRMED (hardening) / Low
- **Evidence:**
  - Loading: `src/m1/wallet.ts:15-30` (own .env parser; `process.env` is not overwritten), `:68-75` (≥12 words means mnemonic, derived via `@stacks/wallet-sdk`), `:77-89`.
  - The key is held as a JS string in `Wallet.key` and in `process.env.STACKS_PRIVATE_KEY` for the process lifetime. This cannot be avoided in Node, but it does mean any dependency code can read it from `process.env`.
  - No logging of the key, wallet object, config or `process.env` was found (grep of every `console.*` and `appendJournal`). Library errors in `@noble/hashes` and `@stacks/common` hex parsing report only `typeof`, never the value.
  - The agent never checks `.env` permissions. install.sh only *prints* the chmod 600 instruction (`install.sh:54-55`).
  - Rotation: `.env.rotation` written 0600 via tmp+rename and chowned like `.env` (`rotate-key-cli.ts:64-70`). The backup (`.env.pre-rotation`, `.env.phrase-backup`) is `copyFileSync`, which inherits the source mode, then `chmod 0600` (`rotate-key-cli.ts:249-250`, `narrow-key-cli.ts:53-54`). "Shred" overwrites with zeros and then unlinks (`rotate-key-cli.ts:72-76`, `narrow-key-cli.ts:34`). That is ineffective on journaling filesystems, SSDs and VPS snapshots.
  - `.gitignore:2-7` covers `.env`, `.env.*` and `*.phrase-backup`. `install.sh:31` excludes `.env*` and KILL from rsync `--delete`.
  - Child processes: `execFileSync("systemctl", ["is-active", SERVICE])` (`rotate-key-cli.ts:87`, no shell) and `execSync("git rev-parse --short HEAD")` (`metrics.ts:42`, constant). The environment, including the key, is inherited by these children. Low risk.
- **Recommendation:** Refuse to start if `.env` is group- or world-readable. Delete `STACKS_PRIVATE_KEY` from `process.env` after `getWallet()` (and pass `env: {}` to `execSync`). Document that the backup files should be treated as burned (rotate if the disk is ever imaged). Consider systemd `LoadCredential=` or an external signer.

### F-13: Network / chain-id validation
- **Label / severity:** CONFIRMED / Low
- **Evidence:**
  - `STACKS_NETWORK` is strictly validated (`wallet.ts:34-40`).
  - The chain ID and broadcast endpoint come from the `"mainnet"|"testnet"` enum passed to `@stacks/transactions`. Broadcasts go to the library's default Hiro node, never to `STACKS_API`, so a malicious `STACKS_API` cannot change where or for which chain transactions are signed. It can only change what the agent *reads* (F-02/F-03).
  - The mainnet-only CLIs and the XYK path refuse non-mainnet (`agent-cli.ts:441,513`; `dlmm-recenter-cli.ts:218`; `smoke-cli.ts:53`; `owner-withdraw-cli.ts:32`; `verify-write-cli.ts:59`; `rotate-key-cli.ts:156-158`; `vault-v2-cli.ts:98`; `vault-v2-multisig-cli.ts:244`).
  - However, the agent's DLMM path has no network term: `dlmmLiveGate` (`agent.ts:277-295`) and `recenterOnce` do not check `w.network`, while `dlmm-execute.ts:69,75` and `dlmm-recenter-exec.ts` hardcode `"mainnet"`. Flash is the same (`flash-rebalance-exec.ts:103-107,130-136`).
  - `--live --yes-mainnet` are both baked into the systemd unit (`deepstack-agent.service:37`), so in production the double opt-in is a static configuration rather than a per-run decision.
- **Impact:** With `STACKS_NETWORK=testnet`, `--live --yes-mainnet` and `DLMM_LIVE=1`, the agent would sign mainnet DLMM transactions with whatever key is configured. That matters only if that key is funded on mainnet.
- **Recommendation:** Add `w.network === "mainnet"` to `dlmmLiveGate`/`flashLiveGate`, or assert it inside `executeDescriptor`.

### F-14: vault-v2-cli Allow mode without post-conditions
- **Label / severity:** CONFIRMED / Low
- **Evidence:** `src/m1/vault-v2-cli.ts:118-121`: every `send()` (deposit, request, claim, sweep, return, recover, queue/confirm, ...) uses `PostConditionMode.Allow` with no post-conditions, mainnet included (gated by `--yes-mainnet`, `:98`). The header (`:29-30`) says this is intentional "operator tooling". The v1 `vault-cli.ts:216,242,267,306` is similar.
- **Recommendation:** Use Deny mode plus exact post-conditions at least for `deposit` (STX out = amount), `sweep` and `return`. The multisig builder already does this (`vault-v2-multisig-cli.ts:143-145`).

### F-15: Multisig CLI
- **Label / severity:** Info
- **Evidence:**
  - `vault-v2-multisig-cli.ts:74-77` restricts signing to an allow-list of contract and function. `:198` refuses anything not in Deny mode. `:151-167` decodes the transaction, showing chain, function, arguments, nonce/fee and post-condition mode. `:199-201` requires typed confirmation for principal-changing calls. `:221-224` uses `preSignHash` binding.
  - The fee is displayed but not capped at sign time, so a hostile builder could inflate the fee. The signer must read it.
  - `keys-new` `appendFileSync(..., {mode:0o600})` (`:250`) has no effect on an existing file. Testnet only.

### F-16: KILL switch semantics
- **Label / severity:** CONFIRMED (hardening) / Low
- **Evidence:**
  - `existsSync("KILL")` is relative to the process cwd (`safety.ts:85`, `dlmm-recenter-exec.ts:376,402`, `flash-rebalance-exec.ts:183`, CLIs `owner-withdraw-cli.ts:47`, `rotate-key-cli.ts:96`). The service pins `WorkingDirectory=/opt/deepstack`, but a CLI run from another directory will not see KILL.
  - `existsSync` returns false on EACCES, so a permission error reads as "not killed".
  - The switch is checked once per cycle. A recenter already in progress (withdraw → up to 6 swaps → add, `dlmm-recenter-exec.ts:466-575`) is not interrupted.
  - `KILL_SWITCH=1` needs a restart.
  - Positives: install.sh no longer deletes KILL (`install.sh:24-31`). The DLMM, flash and XYK paths all honour it. The rotation and withdraw CLIs require it.
- **Recommendation:** Use an absolute path (for example `${APP_DIR}/KILL`, derived from the module location), re-check KILL before each broadcast inside multi-step sequences, and treat a stat error as killed.

### F-17: DLMM withdraw min-out = 1
- **Label / severity:** CONFIRMED (documented accepted risk) / Low
- **Evidence:** `dlmm-recenter-exec.ts:466-473` (comment cites external review issue #9). Combined with F-01 (no post-conditions) and F-03 (the withdraw trigger is not oracle-checked against the DLMM pool).
- **Recommendation:** Derive per-bin `minX`/`minY` from the read position with a wide tolerance (for example 5–10%). That still avoids most reverts.

### F-18: Secrets in git history
- **Label / severity:** Info; nothing real-looking found / MISSING EVIDENCE for the devnet mnemonics
- **What was searched (253 commits, `--all`):** `ghp_…{30,}`, `github_pat_`, `sk-or-…`, `hc-ping.com/<uuid>`, `quiknode.pro/<token>`, PEM private keys, `STACKS_PRIVATE_KEY=`, `METRICS_GIST_TOKEN=`, `OPENROUTER_API_KEY=`, `HIRO_API_KEY=`, `COINGECKO_API_KEY=`, `MS_KEY_n=`, `STRATEGY_PRIVATE_KEY=`, 64/66-hex values on lines mentioning key/secret/priv/seed, and runs of ≥12 consecutive BIP-39 words.
- **Results:**
  - No token, API key, healthcheck URL or private key found.
  - The `STACKS_PRIVATE_KEY=` and `METRICS_GIST_TOKEN=` hits (commits 9c129b6, eed81ac in `src/m1/narrow-key-cli.ts`/`rotate-key-cli.ts`; ff95c30 in `docs/PILOT_DEPLOY.md`) were classified without printing: all are code templates or short placeholders (≤ 7 chars containing an ellipsis or `x`).
  - `.env`, `.env.*` (other than `.env.example`), `*.phrase-backup`, `journal/` and `ms-*.hex` were never committed.
  - BIP-39 word runs appear only in `clarinet/settings/Devnet.toml` (commits eafc940, 6f6fe1c, c728fb8; still tracked). The file header describes these as devnet-only, never-funded throwaways. Their addresses are not Clarinet's well-known defaults, so I could not confirm that the corresponding **mainnet** addresses are empty.
- **Note:** one masked-output search was blocked by the session's permission classifier. Classification by length/shape was used instead, and no secret value was printed.
- **Recommendation:** Confirm the Devnet.toml mnemonics have never been funded on mainnet (or replace them with Clarinet's public defaults). Add gitleaks to CI.

### F-19: `.agents/skills/clarity-audit` and `skills-lock.json`
- **Label / severity:** Info
- **Evidence:** `skills-lock.json` pins one skill, `clarity-audit` from GitHub `aibtcdev/skills`, with a `computedHash`. `.agents/skills/clarity-audit/{SKILL.md,AGENT.md}` (281 lines) is documentation-only guidance for AI coding agents doing Clarity audits ("This is a doc-only skill"). There are no executables and it is not imported by runtime code. It was added in 6acc706.
- **Impact:** Development-time only. Third-party prompt content consumed by coding agents is a mild prompt-injection vector for those agents, not for the runtime. The `computedHash` was not independently recomputed (**MISSING EVIDENCE** of the hash algorithm).

### F-20: Ops and privacy notes
- **Label / severity:** Info
- **Evidence:**
  - `deploy/watch.sh` operates as `root@VPS` (`PermitRootLogin prohibit-password`, `provision.sh:35`). `report` interpolates unquoted `$*` into the remote shell (`watch.sh`, `report` case), which is injection by the operator only.
  - The OpenRouter prompt reveals inventory size and mid (`tune.ts:57`).
  - `HEALTHCHECK_URL` is a bearer capability: anyone holding it can send "ok" pings and mask an outage.
  - The gist PAT lives on the hot-wallet host (by design: smallest viable credential, `publish.ts:9-11`).

### F-21: Controls verified as working (Positive)
- **Fee caps:** fixed constants, never API-derived: 50k µSTX (`actions.ts:92`, `flash-rebalance-exec.ts:20`), 200k/300k (`dlmm-execute.ts:70`, `dlmm-recenter-exec.ts:107`), 100k (rotation).
- **Amount caps:** XYK 50 STX / 0.0015 sBTC per swap, LP add/withdraw caps (`agent.ts:51-63`, clamped in `decide`, `:191-192`). DLMM ≤ `DLMM_MAX_TARGET_USD` (250) (`dlmm-recenter-exec.ts:257-258`). Re-add chunks $600. Flash ≤ min(150 STX, FlashStack limits, balance − 100 STX) (`flash-rebalance.ts:38-60`). Pool-share caps on both XYK and DLMM.
- **Nonce safety:** mempool-aware, fail-closed on gap/pending/error (`nonce-safety.ts:30-58`). Enforced on XYK (`agent-cli.ts:303-310,442,512`), DLMM (`dlmm-recenter-exec.ts:409-412`) and flash (`flash-rebalance-exec.ts:187-190`). Manual CLIs instead require KILL plus a stopped agent.
- **Oracle:** fail-closed when the reference is missing (`safety.ts:93-94`). The DLMM path now shares the gate (`agent-cli.ts:813-821`).
- **Rotation:** `rotate-key-cli.ts`. Deny mode with exact `willSendEq` per token (`:204-205`). Typed confirmation of the new address (`:122-128`). Refuses unless KILL is set and the service is stopped (`:95-98`). Only allow-listed assets are moved (`key-rotation.ts:22-41`). Switch verifies the derived address and restores `.env` on mismatch (`:256-260`).
- **narrow-key:** requires `--expect` and verifies it before and after (`narrow-key-cli.ts:38,51,63-67`).
- **Owner withdraw:** destination allow-list `OWNER_WITHDRAW_ADDRESSES`, reserve check, typed confirmation (`owner-withdraw-cli.ts:33-52`).
- **systemd hardening:** NoNewPrivileges, ProtectSystem=strict, ProtectHome, minimal ReadWritePaths (`deepstack-agent.service:46-58`).
- **Bitflow ticker / CoinGecko misuse:** the Bitflow ticker (`crosspool.ts:48`) and the stSTX gap scan are journalled only. Haven rotation is dormant and never broadcasts (`agent-cli.ts:855-860`).

### F-22: Classic appsec checklist
- **Authentication / authorization / sessions / CSRF:** N/A. There is no inbound service: no `createServer`/`listen`/framework anywhere in `src/`, and the firewall allows SSH only (`provision.sh:38-41`). Authorization is enforced by on-chain keys and the operator's SSH access. The dashboard is static and anonymous, holds no credentials, and makes only GET requests.
- **SSRF:** N/A in the server sense: all outbound URLs are constants or come from operator-controlled `.env` (STACKS_API, fallbacks, HEALTHCHECK_URL). Path parameters interpolated into URLs are addresses/txids from the agent's own state. The dashboard interpolates gist-supplied addresses into Hiro paths only after regex validation (`pnl-math.js:99-100`).
- **CORS:** N/A for the agent. The dashboard relies on Hiro's and GitHub raw's CORS policies.
- **Rate limiting:** N/A inbound. Outbound, the code handles provider rate limits (Hiro key, CoinGecko key, RPC failover with per-attempt timeout, `rpc.ts:55-96`).
- **File uploads:** N/A.
- **CLI input validation:** amounts parsed with `Number` and `>0` checks (`owner-withdraw-cli.ts:37-38`, `vault-v2-cli.ts:56-60`). Principals go through `Cl.principal` (library-validated). Multisig vault id is regex-checked (`vault-v2-multisig-cli.ts:70`). `--env=` paths are operator-supplied (narrow-key, vault-v2-cli). State-file paths come from env with fixed defaults under `journal/`. No path traversal from untrusted input was found.
