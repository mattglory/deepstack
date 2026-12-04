# Continuity plan

**Status:** proposed 2026-12 (assessment finding DSA-32, roadmap B7). This plan covers what happens if a founder is unavailable, or if the server is lost. It is honest about the gaps: several protections below are **proposed and not yet in place**, and they are marked as such.

Roles used here:
- **Operator:** runs the server and deploys.
- **Security lead:** reviews changes and holds the halt key.
- **Owner:** holds the capital and the cold addresses.

Who holds each role by name is in the private access register.

## 1. What must keep working

| Function | Who can do it today | Gap |
|---|---|---|
| **Stop trading** | The operator (`deploy/watch.sh kill`, or KILL on the server) | The security lead's independent halt key is **proposed** (#50) and not installed. Until it is, only the operator can halt |
| **Notice a problem** | Whoever receives healthchecks.io alerts | The off-host wallet watcher that alerts both founders is **proposed** (#53) |
| **Move owner funds out** | The operator, on the server (`m1:withdraw`, to allow-listed owner addresses only) | Needs server access. No second person can do it today |
| **Recover the agent key if the server is lost** | Either custodian, by decrypting the key backup offline ([`KEY_CUSTODY.md`](KEY_CUSTODY.md)) | Only works if the backup exists and was verified for the current key. Whether it was is tracked in the private custody record (§4) |
| **Rebuild the server** | The operator | The daily encrypted state backup (journal, holds, flows, metrics) to a private repository is **proposed** (roadmap B3). Without it, a rebuild loses the pending re-add and failure-streak state |
| **Merge and deploy code** | The operator (repository admin) | Two-person approval is **proposed** (#52). Today the security lead has read access only |

## 2. If a founder is unavailable

**The operator is unavailable (short term, under a week):**
1. The agent keeps running on its own safety limits. Nothing needs to be done unless an alert fires.
2. If an alert fires: halt. Once #50 is installed, the security lead uses the halt key. Until then, nobody else can halt. **This is the main continuity gap today.**
3. No deploys, no configuration changes and no capital moves until the operator is back. The change policy (#52) allows halting without approval; resuming needs both founders.

**The operator is unavailable (long term or permanently):**
1. Halt (halt key, once installed).
2. A custodian recovers the agent key from its encrypted backup, on an offline machine ([`KEY_CUSTODY.md`](KEY_CUSTODY.md), recovery).
3. With that key, move the funds to the owner's cold addresses from a fresh, trusted machine. Then treat the key as exposed and retire it.
4. Access to the provider account and repository admin are recovered through their providers' own processes. This depends on arrangements recorded privately.

**The security lead is unavailable:** operations continue. Sensitive changes wait, because the change policy needs a second approver; halting is always allowed. Remove their halt key if the absence is permanent.

## 3. If the server is lost

1. Trading stops by itself (no host, no signing).
2. Provision a new host, restore the agent key from its encrypted backup, and restore state from the latest backup (B3, when in place).
3. Rotate the key soon after: it has been outside the server once ([`KEY_MANAGEMENT.md`](KEY_MANAGEMENT.md)).
4. The recovery time hasn't been measured yet. A timed restore drill on a scratch machine is part of B3.

## 4. Records kept privately

These are kept privately because they describe the defences:
- the access register (who holds what, MFA status);
- the custody record (key holders, fingerprints, ciphertext locations, backup verification for the current key);
- the incident runbook.

## 5. Drills

- Halt drill: when #50 is installed, then quarterly.
- Restore drill: when B3 is in place, then quarterly (roadmap F4).
- Incident tabletop with both founders: before any outside capital (roadmap E4), then quarterly.

## 6. Review

This plan is reviewed when a founder joins or leaves, after each drill, and after any incident.
