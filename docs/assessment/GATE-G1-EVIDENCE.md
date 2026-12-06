# Gate G1 — architecture and requirements validated (evidence pack)

Gate definition (PRODUCTION-READINESS.md §3): *written architecture, requirements and NFRs; trust
model agreed.* Passes when the founders sign off the architecture, the threat model and the NFR
targets. P1 track (owner-capital agent) was assessed "passable now"; the P2 track (outside
deposits) additionally needs the v3 strategy design and is **not** claimed here.

Validation performed 2026-12-05 by the security lead's agent against `main` at `ac90289`.

## 1. Documents under validation

| Document | Role | State |
|---|---|---|
| [ARCHITECTURE-OVERVIEW.md](ARCHITECTURE-OVERVIEW.md) | System architecture as built | Validated; stale caveats corrected at this validation (each marked RESOLVED with its roadmap item) |
| [WEB3-SECURITY-ASSESSMENT.md](WEB3-SECURITY-ASSESSMENT.md) + architecture §4 | Threat model / trust boundaries | Validated; trust-boundary list updated (two-source oracle, post-rotation key, pending #128/#122) |
| [RISK-REGISTER.md](RISK-REGISTER.md) | Findings register (DSA-01…33) | Current; remediation state lives in beads (ds-asm ↔ ds-rmp) |
| NFR targets | §3 below | **New at this validation** — assembled from DATA-AND-DISASTER-RECOVERY.md §3, SAFETY_CONTROLS.md, RPC_BUDGET.md, agent.ts/safety.ts defaults; needs founder approval (that approval is part of the G1 sign-off) |

B9 (requirements/NFRs/v2 strategy design) closed 2026-11-17 as superseded: v2 stays off mainnet,
so the v2 strategy-integration half was dropped; what carries to v3 is tracked in ds-rmp.3.21.
Note: the v2 fix PRs #59/#60 were closed **unmerged** on 2026-11-17 — the protections exist as
reviewed designs, which makes ds-rmp.3.21 (carry them into v3) the load-bearing item.

## 2. Validation method and results

Every checkable claim in the architecture document was re-verified against `ac90289` (code read,
test runs, CI state, on-chain reads where relevant). Results:

- §3 caveats: **8 of 9 resolved on main** (C1, C2, C3, C5, C6, C7, C8, B4/B5 — verified in code:
  `risk-state.ts`, `atChainTip`/`withRpc` everywhere, `broadcastSigned`, Deny-mode
  post-conditions, two-source oracle with staleness, one-directional AI, KILL re-check per
  broadcast, atomic metrics, harness coverage). The 9th (FLASH_LIVE looks like a switch but is
  not sufficient) stands and is documented behaviour.
- §6 observations 2–5: resolved or superseded as marked. Observation 1 (no redundancy anywhere)
  stands by design for P1 and is the stated constraint behind gates G4–G6.
- Main moved from `690c5b0` to `ac90289` since the baseline: 25+ merged PRs, all listed in
  architecture §7; test count 309 → 590 on main (602 with #128, 600 with #129); clarinet 127.
- No new discrepancies between the README's high-level claims and the code beyond those already
  tracked in ds-asm.21 / PR #123.

## 3. NFR targets (P1, owner-capital agent) — for founder approval

| NFR | Target | Basis / current evidence |
|---|---|---|
| Availability | ≥95% of 30-min cycles | 97.3% over the 30-day pilot (PILOT_RESULTS); telemetry cadence 30 min |
| RPO | journals 24 h; metrics 30 min; **key: RPO 0 (recoverability mandatory)** | DATA-AND-DISASTER-RECOVERY.md §3 proposal; backup automation is B3 (open) |
| RTO | 4 h to observe-only; 24 h to live trading | Same proposal; restore drill pending (B3) |
| Loss limits | drawdown halt 15% (USD-measured); oracle divergence halt 5%; per-swap ≤ 50 STX / 0.0015 sBTC; slippage ≤ 100 bps base (AI may only tighten) | `safety.ts` defaultSafetyParams; `agent.ts` defaults; #97 |
| Exposure caps | XYK ≤ 2% of pool; DLMM ≤ $250 and ≤ 10% of local ±width depth | `agent.ts`; `dlmm-recenter-exec.ts`; reviewed against the live book 2026-12-04 (RPC_BUDGET.md §3) |
| RPC budget | ≤ 50 req/min unauthenticated, 900 with key; alert at 80% or any 429 | `rpc-budget.ts` (#129, pending merge) |
| Fail-closed | any unreadable risk state, bad wallet read, or missing price stops writes | SAFETY_CONTROLS.md; read-consistency (#128, pending) |
| Change control | sensitive changes two-person; freeze on caps/venues/strategies until G3–G5 | CHANGE_MANAGEMENT.md (#52, merged) |
| Outside deposits | none before G1–G8 all pass | CHANGE_MANAGEMENT.md freeze |

## 4. Sign-off

Signing approves: the architecture as documented (§1), the threat model (§1), and the NFR
targets (§3) for the P1 owner-capital system. P2 (outside deposits) is explicitly out of scope.

- [x] Hillary (security lead) — date: 2026-12-05 (gate owner; P1 track)
- [ ] Matt (operator) — date: *(countersign requested as a follow-up courtesy; not blocking per the bead's acceptance — two-person sign-off is required for G8)*
