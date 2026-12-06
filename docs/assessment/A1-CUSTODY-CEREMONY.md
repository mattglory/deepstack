# A1 key custody: ceremony, ownership, revocation (private)

**Status:** PREPARED 2026-11-04. **Updated 2026-11-05:** Matt's key received (unverified). His plan: testnet rehearsal with the real custodian keys, then the mainnet rotation **6–8 Nov**, before Bitflow's next phase on 10 Nov.
- The code side is **merged**: #48 → main `4941e19`, byte-identical to the reviewed `ae48970`.
- No custodian key exists yet.
- **No rotation has happened, and none may happen until §6 is complete.**

**Beads:** ds-rmp.1.1 (A1), ds-rmp.1.2 (A2), ds-asm.1 / .2.

**Hard rules:**
- No private key, seed, passphrase or decrypted backup is ever generated, pasted or stored in this repo, Beads, chat, logs, email or shared docs.
- Only public keys, fingerprints, sha256 hashes and addresses are written down.

## 1. Roles and ownership register

| Key | Purpose | Owner | Held where | Backup of the key | Expires | Fingerprint (public) |
|---|---|---|---|---|---|---|
| Custodian 1 GPG | Decrypts the hot-key backup | **Matt** (stated by him, 2026-11-04 email) | His hardware token / machine, **not the VPS** | His choice, offline | ? | `12DC 27CE 63BC 765A F8C0 797B 9DF2 1142 DB4F 63B8`: **received by email 2026-11-04, NOT yet voice-verified; attachment not yet checked against it** |
| Custodian 2 GPG | Same | **Hillary** | YubiKey (preferred) or laptop | Encrypted USB in another place | 2y | ☐ |
| Halt SSH key | `ssh deepstack-halt@vps halt` only | **Hillary** | `~/.ssh/deepstack_halt` (`-sk` on FIDO if available) | None needed (re-issue if lost) | n/a | ☐ |
| Agent hot key (new) | Signs agent txs | The service, on the VPS only | VPS `.env` + encrypted backup | Ciphertext copies (§4) | rotate per F3 | address: ☐ |
| Multisig key 3 (v2) | 2-of-3 admin | **Independent third party (not Hillary: L8)** | Their hardware wallet | Theirs | n/a | ☐ |

**Separation rules** (the tool cannot enforce these; this record does):
- The two custodian keys belong to **two different people**. `rotate-key -- new` only checks that there are two distinct keys. Matt holding both would pass it and defeat the design.
- The person who runs `attest` must be a custodian who has **personally decrypted** the backup offline. Neither founder attests on the other's behalf.
- The halt key holder must not be able to resume (enforced: no resume path).
- The independent third multisig participant has no other DeepStack role or access.

## 2. Hillary: create the keys (your machine, offline where possible)

Follow ACCESS-AND-DECISIONS.md §2a. In short:
1. **Matt asked for RSA 4096 (2026-11-04).** The tool is algorithm-agnostic (`gpg --recipient-file`), so RSA works.
   - YubiKey 5: `gpg --card-edit` → `admin` → `key-attr` (RSA 4096 for all three slots) → `generate`.
   - Otherwise: `gpg --quick-gen-key "Hillary Kibet (DeepStack custodian)" rsa4096 cert 2y`, then `gpg --quick-add-key <FPR> rsa4096 encr 2y`. (With an explicit algorithm, `quick-gen-key` makes no encryption subkey, hence the second command.)
   - Check: `gpg -K --with-subkey-fingerprints <FPR>` shows `[C]` primary and `[E]` subkey.
   - Revocation certificate: gpg writes one to `~/.gnupg/openpgp-revocs.d/<FPR>.rev`; copy it to the offline backup.
2. Export **only** the public key: `gpg --armor --export <FPR> > hillary-custodian.pub.asc`.
3. Back up the secret key offline: an encrypted USB kept in a different place from the laptop. Record *where* in your own notes, not here.
4. Halt key: `ssh-keygen -t ed25519-sk -C "deepstack-halt (hillary)" -f ~/.ssh/deepstack_halt` (without FIDO: `-t ed25519`, with a passphrase).
5. Fingerprints: `gpg --fingerprint <FPR>` and `ssh-keygen -lf ~/.ssh/deepstack_halt.pub`.

## 3. Public-key verification (both founders, on a call)

| Step | Who | ☐ |
|---|---|---|
| Send `hillary-custodian.pub.asc` and `deepstack_halt.pub` (email or Signal is fine: public data) | Hillary | |
| Matt imports: `gpg --show-keys --with-fingerprint hillary-custodian.pub.asc` | Matt | |
| Hillary checks Matt's attachment: `gpg --show-keys --with-fingerprint <matt>.asc` equals `12DC27CE63BC765AF8C0797B9DF21142DB4F63B8` **and** has an `[E]` subkey. (The emailed fingerprint came by the same channel as the key, so it proves nothing until read aloud.) | Hillary | |
| **Hillary reads her fingerprint aloud; Matt compares every character** (same for the halt key) | both | |
| The same in reverse for Matt's custodian key | both | |
| Write both fingerprints in §1 and in Beads ds-rmp.1.1 notes, with the date and "verified by voice" | Hillary | |
| Test: each encrypts a short test message to the other; the other decrypts | both | |

## 4. Backup copies (after `rotate-key -- new`)

`new` writes `.env.rotation.backup.asc` (ciphertext) and prints its sha256.
- At least **two copies off the VPS in different places**: Hillary's machine, plus Matt's machine or provider object storage.
- Check the sha256 at each place: `sha256sum` must equal the printed value.
- Then remove the copy from the server (`rotate-key -- --remove-backup`).
- Record where each copy is, and the hash. Never record the plaintext.

## 5. Recovery procedure (server lost)

1. A custodian, **offline**, runs `gpg -d .env.rotation.backup.asc | npm run -s m1:key-backup-verify -- --network mainnet` to confirm the address.
2. The plaintext key goes **only** into the new host's `.env` (mode 0600), typed or piped. It is never saved anywhere else.
3. Immediately afterwards, plan a fresh rotation. The key has now been outside the server once.

Rehearse this on testnet before mainnet (§6).

## 6. Pre-rotation gate (every box, before any mainnet rotation)

| # | Condition | Evidence | ☐ |
|---|---|---|---|
| R1 | Matt approves this A1 design (KEY_CUSTODY.md + this file), in writing | email or PR comment, dated | |
| R2 | Owners in §1 confirmed by name | §1 table | |
| R3 | Both custodian keys exist; fingerprints voice-verified | §3 | |
| R4 | Custodian recovery arrangement agreed (where the secret-key backups live, who knows) | each custodian's own note; "agreed" recorded here | |
| R5 | Independent third multisig participant **identified** (needed for v2/C15, not for the hot-key rotation; recorded so it isn't forgotten) | name, or "pending" with owner | |
| R6 | **Testnet rehearsal done end to end:** `new --testnet` → offline decrypt + `key-backup-verify` → `attest` → `plan` → `move` → `switch` | txids, attestation JSON (no secrets) | |
| R7 | Rotation plan written: date, agent stopped, KILL present, backup taken, who does what | this section + Beads | |
| R8 | Halt key installed and drilled (so a second person can stop it if something goes wrong) | SERVER-SESSION-PLAN H1–H9 | |
| R9 | M10 answered: do `OWNER_WITHDRAW_ADDRESSES`, any multisig signer or the strategy key come from the exposed phrase? | Matt's answer | |

**Rotation itself (A2):** Matt runs it. After it, the lead runs `verify-rotation.py` (`.beads/review/assessment-2026-11-03/verify-rotation.py`) with the old and new addresses. Keep its output, which contains addresses, balances and txids only, in VERIFICATION-LOG.md.

## 7. Revocation and compromise

| Event | Action |
|---|---|
| **A custodian GPG key is lost** | The other custodian can still decrypt (1-of-n). Create a replacement key, verify it by voice, and at the next rotation encrypt to the new set. If both are lost, recoverability is gone: rotate the hot key now while the server is healthy |
| **A custodian GPG key is compromised** | Treat the hot key as exposed, because the attacker can decrypt any ciphertext copy they obtain. (1) Engage the halt. (2) Rotate the hot key to a backup encrypted to the new key set. (3) Destroy the old ciphertext copies. (4) Revoke: `gpg --gen-revoke <FPR>` → publish/send the revocation certificate. Generate a revocation certificate **now**, at creation, and store it with the secret-key backup |
| Custodian key nearing expiry | `gpg --quick-set-expire <FPR> 2y` and re-send the public key. Existing ciphertext stays decryptable |
| **Halt key lost or compromised** | Matt removes its line from `/var/lib/deepstack-halt/.ssh/authorized_keys` by re-running `install-halt-access.sh` with the remaining keys. A stolen halt key can only stop trading (and read `status`), never move funds |
| **Hot key suspected exposed** | Halt; rotate (A2 flow); verify with `verify-rotation.py`; watcher alerts on anything else |
| A person leaves | Rotate the hot key to a backup encrypted to the remaining and new custodians; remove their halt key; update §1 |

## 8. Access separation summary

| Capability | Matt | Hillary | Independent |
|---|---|---|---|
| Root on the VPS | yes | no (supervised sessions only) | no |
| Decrypt the hot-key backup | yes (custodian 1) | yes (custodian 2) | no |
| Engage the halt | yes | yes (halt key) | — |
| Lift the halt / restart trading | **yes, only** | no | no |
| Merge to main (after A3) | needs a non-author review | needs a non-author review | — |
| v2 admin (2-of-3) | key 1 | **no** (L8) | key 3 |
