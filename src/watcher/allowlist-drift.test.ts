// The watcher's allowlist is a deliberate copy of what the agent calls (allowlist.ts). This test
// keeps the copy from going stale (review R53-2): every contract the agent's code names must be
// on the allowlist, or listed below with the reason the watcher doesn't need it. A new contract
// in src/m1 or src/m2 fails here until someone decides which.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { MAINNET_ALLOWLIST, TESTNET_ALLOWLIST } from "./allowlist.js";

// Contracts the agent's code names that the watcher deliberately does NOT allowlist.
const NOT_WATCHED: Record<string, string> = {
  // Read-only: quotes, valuation and status reads. The wallet never calls or pays them.
  "dlmm-core-v-1-1": "read-only (dlmm-read.ts bin math)",
  "pox-4": "read-only (vault-v2-multisig-cli.ts get-pox-info)",
  "stableswap-stx-ststx-v-1-1": "read-only (ststx-gap.ts quotes)",
  "stableswap-stx-ststx-v-1-2": "read-only (ststx-gap.ts quotes)",
  "stx-ststx-lp-token-v-1-1": "read-only argument (ststx-gap.ts quotes)",
  "stx-ststx-lp-token-v-1-2": "read-only argument (ststx-gap.ts quotes)",
  // Token and trait contracts passed as arguments; the funds go to the pool, not to them.
  "ststx-token": "argument to the stSTX pool; never called or paid",
  "token-aeusdc": "argument to the exit-only aeUSDC pool; never called or paid",
  "sip-010-trait-ft-standard-v-1-1": "trait reference",
  // Attended operator tools. A call from the agent wallet SHOULD alert (docs/WALLET_WATCHER.md):
  // add it with WATCH_CONTRACT_ALLOWLIST for the duration of an attended run.
  "deepstack-vault": "v1 vault, attended vault-cli only",
  "deepstack-vault-token": "v1 vault share token, attended vault-cli only",
};

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return sources(p);
    return p.endsWith(".ts") && !p.endsWith(".test.ts") && !p.endsWith(".harness.ts") ? [p] : [];
  });
}

function referenced(): Map<string, string> {
  const found = new Map<string, string>(); // contract name -> first file naming it
  const fullId = /\b(?:SP|SM)[0-9A-Z]{28,41}\.([a-z][a-z0-9-]*)/g;
  // Names assigned where the agent builds contract ids: `name: "…"`, `contractName: "…"`,
  // `const ROUTER = "…"`, `RECEIVER_NAME = "…"`, `VAULT = "…"` (dlmm-write, contracts, m2, vault CLIs).
  const named = /\b(?:[A-Z_]*NAME|[A-Z_]*ROUTER|VAULT|TOKEN|CORE|name|lp|contractName)\s*[:=]\s*"([a-z][a-z0-9-]*)"/g;
  for (const f of [...sources("src/m1"), ...sources("src/m2")]) {
    const s = readFileSync(f, "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
    for (const re of [fullId, named]) for (const m of s.matchAll(re)) if (!found.has(m[1])) found.set(m[1], f);
  }
  return found;
}

const allowNames = new Set([...MAINNET_ALLOWLIST, ...TESTNET_ALLOWLIST].map((e) => e.id.split(".")[1]).filter(Boolean));

test("every contract the agent's code names is on the watcher allowlist or explicitly not watched (R53-2)", () => {
  const missing = [...referenced()].filter(([n]) => !allowNames.has(n) && !(n in NOT_WATCHED)).map(([n, f]) => `${n} (${f})`);
  assert.deepEqual(missing, [], "add these to src/watcher/allowlist.ts, or to NOT_WATCHED here with the reason");
});

test("the not-watched list has no stale entries", () => {
  const refs = referenced();
  assert.deepEqual(Object.keys(NOT_WATCHED).filter((n) => !refs.has(n)), []);
});

test("the scan sees the agent's main call targets (guards against the regex silently matching nothing)", () => {
  const refs = referenced();
  for (const n of ["xyk-core-v-1-2", "dlmm-liquidity-router-v-1-2", "dlmm-swap-router-v-1-2", "sbtc-token", "usdcx", "deepstack-rebalance-receiver"]) {
    assert.ok(refs.has(n), n);
  }
});
