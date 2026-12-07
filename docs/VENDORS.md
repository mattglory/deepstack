# External dependencies (vendor list)

**Status:** proposed 2026-12 (assessment finding DSA-32, roadmap B7). This lists every outside service the agent, its tooling or its public evidence relies on, taken from the code on `main`. For each one it gives what breaks if that service fails or misbehaves, and what protects against that today. Accounts and who holds them are recorded privately in the access register.

"Fails closed" means the agent sends nothing that cycle, and the cycle is reported as failed.

## On the trading path

| Service | Used for | If it fails or misbehaves | Protection today |
|---|---|---|---|
| **Hiro Stacks API** (`api.mainnet.hiro.so`, `api.hiro.so`) | Every chain read (balances, pools, positions, pinned to one block per cycle), nonces, broadcasts, transaction status | Down: every cycle fails closed. The owner CLIs (`m1:withdraw`, `m1:flow`) can't run either. Wrong data: bounded by the external price check, post-conditions and min-outs | `STACKS_API_FALLBACKS` supports a second provider, but **none is configured: Hiro-only by decision until there is outside capital**. One retry at a fresh tip for lagging nodes (#115) |
| **DefiLlama** (`coins.llama.fi`) | One of the two external price sources (safety check); STX and BTC USD prices for DLMM sizing and for owner withdrawal records; BTC daily closes for trend mode (observe only) | Down: no external reference, so the agent fails closed and owner token withdrawals refuse to send. Wrong price: the safety check needs both sources to agree, within a band, with the pool | Two-source agreement; staleness bound (`EXTERNAL_PRICE_MAX_AGE_SECS`) |
| **CoinGecko** (`api.coingecko.com`) | The second external price source | Down or rate-limited: no external reference, so the agent fails closed (the anonymous tier often returns 403; `COINGECKO_API_KEY` set) | As above |
| **Bitflow** (on-chain XYK pools, HODLMM DLMM core and router contracts) | The venues the agent trades and provides liquidity on | A paused, upgraded or exploited contract can lock or lose funds held in a position. A thin or manipulated pool gives bad prices | Contract ids pinned in code; deny-mode post-conditions and min-outs on every transaction; per-trade and position caps; pool-watch; external price check |
| **Token issuers**: sBTC (`SM3VDXK3…JFQ4.sbtc-token`), USDCx (`SP120SBR…2CNE.usdcx`) | Two of the three assets held | A depeg or freeze devalues holdings, and no code can prevent it | Exposure caps; USDCx peg checks in trend mode (observe only today) |
| **Stacks / Bitcoin networks** | Settlement | Stalled blocks: transactions stay pending and cycles wait | Confirmation timeouts; nothing is re-sent automatically |

## Monitoring and evidence

| Service | Used for | If it fails or misbehaves | Protection today |
|---|---|---|---|
| **healthchecks.io** | The dead-man's switch: the agent pings each cycle, ok or fail, and it alerts when pings stop | Down: **no alert reaches anyone**, and the agent keeps running. A leaked check URL lets someone send a false "ok" | The URL is treated as a secret. The proposed off-host watcher (#53) is a second, independent alert path |
| **GitHub Gist** (metrics mirror) | Public telemetry, read by the dashboard and the allocator CLI | Down: the dashboard goes stale. Tampered: false public figures | The dashboard checks the wallet and timestamps (proposed #122); every figure can be checked on chain |
| **Vercel** | Hosts the public dashboard | Down: the dashboard is offline; trading is unaffected | None needed |
| **Hiro explorer** (`explorer.hiro.so`) | Links only | Links break | None needed |

## Optional, or off the trading path

| Service | Used for | If it fails |
|---|---|---|
| **OpenRouter** | Optional AI tuning. It can only tighten risk, never loosen it | Falls back to the safe defaults |
| **Coinbase Exchange** (candles) | Verifies BTC daily closes for trend mode (observe only) | Trend mode makes no decision that day, and alerts after two |
| **Bybit** (funding rate) | Paper hedge record only | The record is skipped; no effect on trading |
| **Bitflow ticker API** | Cross-pool opportunity record (paper) | The record is skipped |
| **DefiLlama yields** (`yields.llama.fi`) | Research scripts | None for the agent |

## Build, deploy and code

| Service | Used for | If it fails or misbehaves | Protection today |
|---|---|---|---|
| **GitHub** (repository, Actions) | Source of truth; CI checks required on `main`; `install.sh` reads the CI status of the exact commit before deploying | Down: no deploys (the agent keeps running). Compromised account: malicious code could be merged | Branch protection (required checks, admins included); deploy by pinned SHA only after green CI. Code-owner review and two-person approval are proposed (#52) |
| **npm registry** | Dependencies | A malicious package version (supply chain) | Lockfile; `npm ci --ignore-scripts` on the server; Dependabot; dependency audit in CI |
| **NodeSource** (`deb.nodesource.com`) | Node.js on a freshly provisioned server | No new server can be provisioned; a compromised package installs on the host | Used only at provisioning |
| **Server provider** (not named publicly) | Runs the agent and holds its key | Outage: trading stops (fails safe). Account loss or wipe: **the hot key is lost unless its encrypted backup exists**. Provider compromise: the key is exposed | Key backup and recovery ([`KEY_CUSTODY.md`](KEY_CUSTODY.md)); daily state backup (proposed B3); hot wallet kept to working capital |

## Review

Update this list in the same PR whenever code starts or stops calling an outside service. Review it with the key policy at least yearly.
