// Unit tests for the cycle-to-cycle wallet read check (read-consistency.ts). The rule: a raw
// balance can only fall through a transaction this account signed, and every such transaction
// raises the account nonce. So a fall with an unchanged nonce, or a nonce that goes backwards,
// means the read itself is wrong and the agent must not act on it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readInconsistency, type WalletRead } from "./read-consistency.js";

const read = (nonce: bigint, balances: Record<string, bigint>): WalletRead => ({ nonce, balances });

test("readInconsistency: first read of a run (nothing to compare) → null", () => {
  assert.equal(readInconsistency(null, read(5n, { stx: 100n })), null);
});

test("readInconsistency: same nonce, same balances → null", () => {
  assert.equal(readInconsistency(read(5n, { stx: 100n, sbtc: 7n }), read(5n, { stx: 100n, sbtc: 7n })), null);
});

test("readInconsistency: same nonce, a balance rose (incoming transfer or dust) → null", () => {
  assert.equal(readInconsistency(read(5n, { stx: 100n, sbtc: 7n }), read(5n, { stx: 150n, sbtc: 7n })), null);
});

test("readInconsistency: same nonce, a balance fell → names the asset and both values", () => {
  const r = readInconsistency(read(5n, { stx: 100n, sbtc: 523612n }), read(5n, { stx: 100n, sbtc: 0n }));
  assert.ok(r);
  assert.match(r!, /sbtc 523612 → 0/);
  assert.match(r!, /nonce unchanged at 5/);
  assert.doesNotMatch(r!, /stx 100/);
});

test("readInconsistency: same nonce, several balances fell → lists every one", () => {
  const r = readInconsistency(read(9n, { stx: 100n, sbtc: 7n, lp: 3n }), read(9n, { stx: 99n, sbtc: 7n, lp: 0n }));
  assert.match(r!, /stx 100 → 99/);
  assert.match(r!, /lp 3 → 0/);
});

test("readInconsistency: an asset missing from the new read counts as zero", () => {
  const r = readInconsistency(read(5n, { stx: 100n, lp: 3n }), read(5n, { stx: 100n }));
  assert.match(r!, /lp 3 → 0/);
});

test("readInconsistency: nonce advanced (a transaction of this account confirmed) → null even if balances fell", () => {
  assert.equal(readInconsistency(read(5n, { stx: 100n, sbtc: 7n }), read(6n, { stx: 1n, sbtc: 0n })), null);
});

test("readInconsistency: nonce went backwards → the read is from older chain state", () => {
  const r = readInconsistency(read(6n, { stx: 100n }), read(5n, { stx: 100n }));
  assert.match(r!, /nonce went backwards \(6 → 5\)/);
});
