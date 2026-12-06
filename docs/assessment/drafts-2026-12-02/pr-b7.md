## Why

The assessment (DSA-32, roadmap B7) found no written key policy, vendor list or continuity plan. Those rules lived in our heads and in chat. This PR writes down the public half. The incident runbook and the access register, which name commands, people and weak points, are kept privately and shared between us.

## Change

Docs only, no code.
- **`docs/KEY_MANAGEMENT.md`:**
  - every key and credential, by role, with what it can do, where it's stored, who holds it (by role) and its backup;
  - six rules (one key per purpose, generated where it lives, verified out of band, least funds hot, no secrets in the repo, separation);
  - rotation triggers, with the 11 Nov rotation as the precedent. No routine schedule is set yet: that's for us to agree (F3);
  - compromise: halt first.
- **`docs/VENDORS.md`:** every outside service the code calls, taken from the code on `main`. For each one, what breaks if it fails or misbehaves, and the protection today. It says plainly where there is none: Hiro-only RPC by decision, and no alerting if healthchecks.io itself is down.
- **`docs/CONTINUITY.md`:** what happens if either of us is unavailable, or the server is lost. Each gap is marked: the halt key (#50), the watcher (#53), the state backup (B3) and two-person approval (#52) are proposed, not yet in place. **The main gap today: while the operator is unreachable, nobody else can halt or withdraw.**

It links to `CHANGE_MANAGEMENT.md` (#52) and `INDEPENDENT_HALT.md` (#50). Those links resolve once those PRs merge.

## For approval

Both of us need to approve this (B7 acceptance: "approved; tabletop scheduled"). Points to check:
1. The roles in the inventory, especially the retired key: it still holds the v1 vault roles (C11). Who holds it now?
2. A routine rotation schedule for the agent key (§3): propose one, or leave it "none yet"?
3. A date for the first incident tabletop (about 60 minutes; I have the script).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
