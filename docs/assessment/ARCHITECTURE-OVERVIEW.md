# Architecture overview

Baseline: `main` at `690c5b0` (2026-11-01), assessed 2026-11-03. This document describes the system as it is built, not as it is described elsewhere. Where the code and the docs disagree, the code wins and the disagreement is noted.

**Validated 2026-12-05 against `main` at `ac90289` for gate G1** (evidence: [GATE-G1-EVIDENCE.md](GATE-G1-EVIDENCE.md)). The §3 caveats and §6 observations are updated to what is now fixed, each marked RESOLVED with its roadmap item; the hot wallet is the post-rotation `SP33TPST13VDWXV25YS08PDYJ383597BJJYHP4YV4` (the old `SP23PF43…WK60` remains v1 admin until C11). Everything else describes the system as assessed.

## 1. What the system is

DeepStack is two things that share one repository and one hot key.

1. **An autonomous liquidity agent** (TypeScript, Node 22, run through `tsx`). It is a single long-running process on a single VPS under systemd. Every 30 minutes it reads the chain, runs a safety gate, decides, and signs and broadcasts mainnet transactions from a hot wallet (`SP33TPST13VDWXV25YS08PDYJ383597BJJYHP4YV4` since the November rotation; previously `SP23PF43T06AH0BA2XD7XYKH16GECH242S238WK60`). It manages:
   - a full-range position in Bitflow's XYK sBTC/STX pool;
   - a concentrated position in Bitflow HODLMM's (DLMM) sBTC/USDCx pool.

   It trades **only the owner's capital** (`README.md:151-156`).
2. **A set of Clarity contracts** for an epoch-based deposit vault:
   - v1 is on mainnet, paused and wound down.
   - v2 is on testnet only.
   - v3 is a design note.
   - A FlashStack flash-loan receiver is on mainnet; its route is paused.

There is no web backend, no database and no inbound network service. The public dashboard is a static HTML file on Vercel. It reads the agent's telemetry from a GitHub gist and transaction history from the public Hiro API.

## 2. System architecture

```mermaid
flowchart TB
  subgraph Operator["Operator (Matt) laptop"]
    DEV[git / gh / self-merge]
    WATCH[deploy/watch.sh<br/>ssh root: status, logs, kill, sync]
    CLIS[operator CLIs<br/>rotate-key, withdraw, dlmm-recenter,<br/>vault-v2, multisig]
  end

  subgraph VPS["Single VPS (provider UNKNOWN), hot-wallet host"]
    direction TB
    ENV[(.env 0600<br/>agent key + API tokens)]
    subgraph AGENT["systemd: deepstack-agent (node --import tsx src/m1/agent-cli.ts --live --yes-mainnet)"]
      READ[Read market<br/>pool.ts/stacks.ts, quotes, wallet, dlmm-read/position]
      GATE[Safety gate<br/>safety.ts: KILL, pool paused,<br/>CoinGecko divergence 5%, drawdown 15%]
      DECIDE[Decision core<br/>agent.ts, allocation, lvr, dlmm-recenter]
      EXEC[Executors<br/>actions.ts XYK, dlmm-execute / dlmm-recenter-exec]
      TEL[journal.ts, metrics.ts, publish.ts]
      AI[ai/tune.ts<br/>OpenRouter, every 10 cycles]
    end
    STATE[(journal/*.jsonl + state files<br/>dashboard/metrics.json, KILL)]
  end

  subgraph Chain["Stacks mainnet"]
    XYK[Bitflow XYK core + sBTC/STX pool]
    DLMM[Bitflow DLMM router / pool sBTC/USDCx]
    FS[FlashStack core<br/>receiver whitelisted, route paused]
    V1[deepstack-vault v1<br/>paused, 0 TVL, admin = hot key]
    RCV[deepstack-rebalance-receiver<br/>owner = hot key]
  end

  subgraph Testnet["Stacks testnet"]
    V2[deepstack-vault-v2 + token<br/>2-of-3 multisig admin]
  end

  subgraph Ext["Third-party services"]
    HIRO[Hiro API<br/>reads + broadcast]
    CG[CoinGecko<br/>reference price]
    DL[DefiLlama<br/>DLMM USD sizing]
    OR[OpenRouter LLM]
    HC[healthchecks.io]
    GIST[(GitHub gist<br/>metrics mirror)]
    BFT[Bitflow ticker API<br/>paper scans only]
  end

  VER[Vercel static dashboard]
  PUB[Public viewers]

  ENV --> AGENT
  READ --> GATE --> DECIDE --> EXEC
  AI -. params .-> DECIDE
  READ --> HIRO
  GATE --> CG
  EXEC -- sign + broadcast --> HIRO --> XYK & DLMM
  EXEC -. disabled by const .-> FS
  TEL --> STATE
  TEL -- PATCH --> GIST
  TEL -- ok/fail ping --> HC
  DECIDE --> DL
  READ --> BFT
  AI --> OR
  VER --> GIST
  VER --> HIRO
  PUB --> VER
  WATCH -- ssh root --> VPS
  CLIS -. testnet rehearsals / multisig .-> V2
```

## 3. The agent cycle (as implemented)

From `src/m1/agent-cli.ts` (`main()` at `:637`, `step()` at `:688-880`):

| Step | What happens | Evidence | Caveat |
|---|---|---|---|
| Start | Load `.env` from the cwd. Load the persisted DLMM and flash counters. Build the supervisor. | `wallet.ts:15,77`; `agent-cli.ts:669,674,886` | RESOLVED (C1): the XYK trade counter and drawdown baseline are persisted (`risk-state.ts`: `xyk-trades.json`, `drawdown-baseline.json`); an unreadable file reads as exhausted/unusable, fail closed |
| Read | Pool state, balances, LP, CoinGecko mid, DLMM position | `agent-cli.ts:211-255` | RESOLVED (C2, R105-1): all chain reads route through `withRpc` (failover, per-attempt timeout + abort) and are pinned to one chain tip per snapshot (`atChainTip`) |
| AI tune (every 10 cycles) | OpenRouter, then the vol band overrides it, then allocation overrides it | `:704-744` | RESOLVED (C6): one-directional — slippage only tightens (`min`), the band only widens (`max`), hard caps never come from the AI |
| Safety gate | KILL file, pool paused, divergence >500 bps, drawdown >1500 bps, fail-closed without a price | `safety.ts:82-120` | RESOLVED (C8): KILL is re-checked before every broadcast of the DLMM sequence; C5 added source staleness + a second independent source (DefiLlama) with a divergence bound |
| XYK decide + execute | LP leg, rebalance, capped swap, `waitForTx` | `:278-583` | RESOLVED: `broadcastSigned` has failover + timeouts (C2); Deny-mode post-conditions on every non-input asset and derived withdraw min-outs (C3) |
| DLMM step (if `DLMM_OBSERVE_PAIR`; sends only with `DLMM_LIVE=1`) | `recenterOnce`: open / hold / withdraw, then chunked swaps, then re-add | `:804-854`; `dlmm-recenter-exec.ts` | RESOLVED (B4/B5): the orchestrator runs under a mocked-RPC integration harness with fault injection (`agent-cli.test.ts`, `dlmm-recenter-exec.harness.ts`) |
| Flash route | Unreachable: `FLASH_RECEIVER_ADDS_CAPACITY = false` | `agent.ts:342` | `FLASH_LIVE` in `.env.example` looks like a switch but is not sufficient |
| Telemetry | Journal entry, metrics sample, gist PATCH, healthcheck ping | `:779-880` | RESOLVED (C7): atomic writes; a corrupt `metrics.json` is preserved and alerted, never silently reset |

## 4. Trust boundaries (summary)

The full Web3 trust map is in [WEB3-SECURITY-ASSESSMENT.md](WEB3-SECURITY-ASSESSMENT.md). In short:

- **The hot key is the root of trust.** It controls all agent funds. The pre-rotation key is still admin of mainnet vault v1 and immutable owner of the receiver (retirement is C11, open).
- **The VPS root account is equivalent to the key.** Anyone with root SSH or a supply-chain foothold in `install.sh` holds it too.
- **The agent trusts the Hiro API** for every number it acts on: reserves, quotes, balances, DLMM token identity. The price reference is independent and two-sourced since C5 (CoinGecko + DefiLlama, staleness and disagreement bounds); read-consistency (#128, pending) adds a cycle-to-cycle sanity check on the wallet reads themselves.
- **The dashboard trusts the gist.** That includes which wallet it shows as "on-chain verifiable" (the D4 fixes in #122 pin the wallet set and reject tampered telemetry; pending merge).
- **v2 trusts its strategy key** with up to 50% of assets per epoch, and its multisig signers with everything else. (v2 stays on testnet by the 2026-11-05 founders' decision; v3 removes the strategy-key trust.)

## 5. Module dependency map

```mermaid
graph LR
  subgraph Live["Live path every cycle"]
    AC[agent-cli] --> AG[agent decision core]
    AC --> SAF[safety]
    AC --> POOL[pool.ts / stacks.ts<br/>labelled legacy, actually live]
    AC --> Q[quotes] --> RPC[rpc failover]
    AC --> ACT[actions XYK] --> RPC
    AC --> W[wallet] --> RPC
    AC --> NON[nonce-safety] --> RPC
    AC --> MET[metrics] --> PUB[publish gist]
    AC --> JRN[journal + healthcheck]
    AC --> SUP[supervise]
    AC --> TUNE[ai/tune] & ALLOC[allocation] & LVR[lvr]
  end
  subgraph DLMMg["DLMM, gated by DLMM_OBSERVE_PAIR / DLMM_LIVE"]
    AC --> DRE[dlmm-recenter-exec]
    DRE --> DR[dlmm-recenter pure] & DRD[dlmm-read] & DPOS[dlmm-position] & DW[dlmm-write] & DX[dlmm-execute] & DPS[dlmm-pending-state] & DF[dlmm-fees]
  end
  subgraph Paper["Journal-only"]
    AC --> ARB[arb] & HP[hedged-paper] & XP[crosspool] & SG[ststx-gap] & HAV[haven]
  end
  subgraph Dead["Unreachable in production"]
    AC -.-> FRE[m2/flash-rebalance-exec]
  end
  subgraph Ops["Operator CLIs (manual)"]
    ROT[rotate-key-cli] --> W
    OWD[owner-withdraw-cli] --> W
    DRC[dlmm-recenter-cli] --> DRE
    V2C[vault-v2-cli / multisig-cli] --> W
  end
  subgraph Legacy["Legacy spike"]
    IDX[index.ts / mm.ts / bitflow.ts / feeYield.ts / yield/*]
  end
  DASH[dashboard/index.html] --> PM[dashboard/pnl-math.js]
  ALLOCR[allocator-cli] --> PM
```

The per-module status, tests and persistence are in [MODULE-INVENTORY.md](MODULE-INVENTORY.md).

## 6. Architectural observations

1. **One process, one host, one key, one operator.** There is no redundancy at any layer. The design accepts this for a small owner-capital pilot, but it is the main constraint on every production-readiness domain.
2. **The decision core is pure and well tested; the I/O shell is now harness-tested too.** RESOLVED (B4/B5): `agent-cli.ts` (now ~1,200 lines) is importable and driven end-to-end by the mocked-RPC harness in `agent-cli.test.ts`; the DLMM recenter has a fault-injection harness. `agent.ts`, `dlmm-recenter.ts` and `pnl-math.js` keep their strong unit tests.
3. **RESOLVED (C1): risk state is persisted.** The XYK trade ceiling and the drawdown baseline survive restarts alongside the DLMM and flash counters; unreadable state fails closed.
4. **RESOLVED (C5): the oracle has a second source and a staleness bound.** The safety gate reads CoinGecko and DefiLlama with per-source timestamps and refuses on source disagreement (`EXTERNAL_PRICE_MAX_SOURCE_DIVERGENCE_BPS`, default 200). The trend observe step adds a three-source USDCx peg check (observe-only, #104).
5. **Architecture and requirements now exist** (this document, validated for G1 on 2026-12-05; NFR targets in [GATE-G1-EVIDENCE.md](GATE-G1-EVIDENCE.md)). The README's diagram is accurate at a high level; the gist trust edge and the DLMM path's separate USD sizing are documented here and in the Web3 assessment.

## 7. What changed on main since the 690c5b0 baseline (to ac90289, 2026-12-05)

Merged: risk-state persistence and atomic writes (C1/C7), RPC failover/timeouts/abort + tip pinning with one retry (C2, #111, #115), post-conditions and derived min-outs (C3), pinned DLMM token identities (C4), oracle hardening (C5), one-directional AI (C6), hardening bundle (C8), importable orchestrator + harnesses (B4/B5), CI hardening (B6), hardened deploy pipeline (B1), reservation stages 1–2 + owner claims (#102/#112/#113), drawdown measured in USD (#97), trend observe (#104), owner withdrawals for USDCx and sBTC (#120/#121), stale-empty DLMM read guard (#105), wallet watcher (#53), independent halt (#50), host review script (#51), change management + freeze (#52), env-var reference enforced by CI (#68), SECURITY.md (C13). The hot wallet rotated to `SP33TPST…4YV4`; the agent currently runs with the DLMM position wound down to owner holds.

Pending merge at validation time: read-consistency check (#128), RPC budget monitor (#129), safety-event alerts (#124), dashboard public-evidence fixes (#122), claims alignment (#123), governance pack (#125).
