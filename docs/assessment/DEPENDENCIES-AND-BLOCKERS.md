# Dependencies and blockers

## 1. Critical blockers (stop-the-line)

| Blocker | Blocks | Why | Unblocked by |
|---|---|---|---|
| **Key DR undecided** (DSA-01) | The planned key rotation (~2026-11-05) | Running the rotation as designed makes VPS loss = fund loss | A1 |
| **Exposed key not rotated** (DSA-02) | G3/G4 for P1; v2 mainnet (the deployer, guardian and any derived keys must be clean) | The phrase was on the VPS and in a browser wallet | A2 (after A1) |
| **Unprotected `main` + root pull deploy** (DSA-03/04) | Any trust in "the reviewed code is the running code"; any audit sign-off | One account compromise = the key | A3 → B1 |
| **No funds-movement alerting** (DSA-06) | Safe unattended operation | A theft would be silent | A4 |
| **v2 W-01 / W-03** (DSA-15/16) | v2 mainnet deploy; the audit (the code must be frozen after the fixes) | Value transfer between holders; initialization capture | C9, C10 |
| **No outside reviewer engaged** (DSA-20) | Outside deposits | The prior reviewer is now an insider; the team's own commitment | C14 |
| **Key ceremony unproven** (DSA-19) | v2 mainnet | R18-2 accepted as a gate; key 3 undecided | C15 |
| **Legal position unknown** (DSA-33) | Outside deposits | A custodial pooled vault | C16 |

## 2. Information blockers (owed by people, not code)

| Item | Owed by | Since | Tracked |
|---|---|---|---|
| Grant agreement / milestone text | Matt | 2026-09-28 | ds-7ba.19 |
| Answers to the 2026-10-29 "leftovers" email: `OWNER_WITHDRAW_ADDRESSES` derivation, install.sh, trade-cap wording | Matt | Draft dated 2026-10-29 (`.beads/review/vault-audit/email-leftovers-2026-10-29.md`); whether it was sent is not recorded | ds-xcr notes |
| Rotation and force-recenter txids (~5 Nov) | Matt | 2026-10-29 | ds-7ba.24 |
| VPS provider, OS, SSH keys, snapshots, MFA; healthchecks.io integrations; production `.env` structure | Matt | This assessment | A6, B2 |
| Whether `m1:narrow-key` has run on the VPS | Matt | 2026-10-28 | ds-7ba.24 |
| Who holds the FlashStack admin key; strategy key holder | Matt | This assessment | DSA-19 |
| healthchecks.io uptime history (pilot) | Matt | 2026-09 | ds-7ba.11 (closed, noted) |

## 3. External dependencies

| Dependency | Used for | Failure impact | Fallback today |
|---|---|---|---|
| Hiro API | All reads and all broadcasts | The cycle stalls or fails; no trades | Reads: optional `STACKS_API_FALLBACKS` (configured: UNKNOWN). Hot-path read and broadcasts: **none** |
| CoinGecko | Safety-gate reference price | Trading halts (fail-closed) | None |
| DefiLlama | DLMM USD sizing and the re-add reference | DLMM steps fail | None |
| OpenRouter | AI parameter proposals | Defaults on error; **a hang stalls the cycle** | Partial |
| Bitflow XYK / DLMM contracts | Venues | Positions at the mercy of the venue | Allow-mode trust (DSA-09) |
| FlashStack | Flash route (paused) | None today | n/a |
| GitHub (repo, gist, Actions) | Code, telemetry mirror, CI | Dashboard stale; no CI | Local clones |
| Vercel | Dashboard | Dashboard down | None |
| healthchecks.io | Dead-man's switch | Silent outages | None |
| VPS provider | Everything | Total outage; **after rotation without A1, total loss** | None |
| npm registry / NodeSource | Installs | Supply-chain exposure | Lockfile in CI only |

## 4. Work dependency map

```mermaid
flowchart TD
  subgraph A["Phase A: immediate"]
    A1[A1 Key custody / DR decision]
    A2[A2 Mainnet key rotation]
    A3[A3 Protect main + CODEOWNERS]
    A4[A4 Funds-movement watcher]
    A5[A5 Second operator + access register]
    A6[A6 Host baseline review]
    A7[A7 Change freeze record]
    A8[A8 Shared tracker]
  end
  subgraph B["Phase B: foundation"]
    B1[B1 Hardened deploy]
    B2[B2 Env reference]
    B3[B3 Backup + restore drill]
    B4[B4 agent-cli importable + harness]
    B5[B5 DLMM fault injection]
    B6[B6 CI hardening]
    B7[B7 Governance pack]
    B8[B8 Staging instance]
    B9[B9 Requirements + v2 strategy design]
  end
  subgraph C["Phase C: security"]
    C1[C1 Persist risk state]
    C2[C2 Failover + watchdog]
    C3[C3 Post-conditions all assets]
    C4[C4 Pin DLMM tokens]
    C5[C5 Oracle hardening]
    C7[C7 Atomic / fail-closed state]
    C9[C9 v2 fixes W-01 W-02]
    C10[C10 v2 deploy tooling]
    C11[C11 Retire old key roles]
    C14[C14 Outside audit]
    C15[C15 Key ceremony]
    C16[C16 Legal opinion]
  end
  subgraph D["Phase D: reliability"]
    D1[D1 Safety-event alerts]
    D4[D4 Public evidence fixes]
  end
  subgraph E["Phase E: production prep"]
    E1[E1 Docs + claims checklist]
    E2[E2 v2 mainnet docs]
    E3[E3 Testnet dress rehearsal]
    E4[E4 IR tabletop + 2nd-operator drill]
    E5[E5 Mainnet v2 deploy]
    E6[E6 Go-live record]
  end

  A1 --> A2 --> C11
  A2 --> D4 --> E1
  A3 --> B1
  A6 --> B1
  A3 --> B6
  A3 --> A8
  B1 --> B8
  B2 --> B3
  B2 --> B8
  A4 --> D1
  A5 --> B7 --> E4
  A5 --> E4
  B4 --> C1
  B4 --> C2
  B4 --> B5 --> C3
  B9 --> C9 --> C10
  C9 --> C14
  C10 --> C14
  B9 --> C15
  B9 --> C16
  C10 --> E3
  C15 --> E3
  C10 --> E2
  C14 --> E2
  E3 --> E5
  C14 --> E5
  C16 --> E5
  E5 --> E6
  E1 --> E6
  E2 --> E6
  E4 --> E6
```

## 5. Gates versus work items

| Gate | Requires |
|---|---|
| G1 | B9 |
| G2 (P2) | B9, E3 |
| G3 | A2, A3, A5, C1, C3–C9, C11, D4 |
| G4 | A2, A3, A6, B1, B6 |
| G5 | A1, A4, B3, C7, D1, D3 |
| G6 | B4, B5, B8, C2, D2, E3, E4 |
| G7 | C13, C14, C15, C16 |
| G8 | E1, E2, E5, E6 |
