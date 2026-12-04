// Unit tests for the RPC budget monitor (rpc-budget.ts, roadmap D2). The window counter takes an
// injectable clock; budgetStatus is pure. Env-derived defaults are tested with save/restore.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  noteStacksApiRequest,
  noteStacksApiResponse,
  rpcUsage,
  resetRpcUsage,
  rpcBudgetPerMin,
  rpcBudgetAlertPct,
  budgetStatus,
} from "./rpc-budget.js";

const withEnv = (vars: Record<string, string | undefined>, fn: () => void) => {
  const saved: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) {
    saved[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  try {
    fn();
  } finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
};

test("rpcUsage: counts requests in the trailing 60 s and prunes older ones", () => {
  resetRpcUsage();
  const t0 = 1_000_000;
  noteStacksApiRequest(t0);
  noteStacksApiRequest(t0 + 30_000);
  assert.deepEqual(rpcUsage(t0 + 30_000), { requests: 2, rateLimited: 0 });
  // 61 s after the first request it has left the window; the second is still in it
  assert.deepEqual(rpcUsage(t0 + 61_000), { requests: 1, rateLimited: 0 });
  assert.deepEqual(rpcUsage(t0 + 120_000), { requests: 0, rateLimited: 0 });
});

test("rpcUsage: only 429 responses count as rate-limited", () => {
  resetRpcUsage();
  const t0 = 2_000_000;
  noteStacksApiResponse(200, t0);
  noteStacksApiResponse(404, t0);
  noteStacksApiResponse(500, t0);
  noteStacksApiResponse(429, t0);
  assert.deepEqual(rpcUsage(t0), { requests: 0, rateLimited: 1 });
  assert.deepEqual(rpcUsage(t0 + 61_000), { requests: 0, rateLimited: 0 }, "429s age out of the window");
});

test("budgetStatus: null under the alert threshold", () => {
  assert.equal(budgetStatus({ requests: 39, rateLimited: 0 }, 50, 80), null);
});

test("budgetStatus: alerts at the threshold and names the numbers", () => {
  const r = budgetStatus({ requests: 40, rateLimited: 0 }, 50, 80);
  assert.ok(r);
  assert.match(r!, /40 Stacks API requests in the last minute/);
  assert.match(r!, /80% of the 50\/min budget/);
});

test("budgetStatus: any 429 alerts, even with zero counted requests", () => {
  const r = budgetStatus({ requests: 0, rateLimited: 2 }, 900, 80);
  assert.ok(r);
  assert.match(r!, /2 HTTP 429 in the last minute/);
  assert.match(r!, /other processes on the same key count too/);
});

test("budgetStatus: a misconfigured budget is loud, not silent (R3-2)", () => {
  assert.match(budgetStatus({ requests: 0, rateLimited: 0 }, Number("abc"), 80)!, /misconfigured/);
  assert.match(budgetStatus({ requests: 0, rateLimited: 0 }, 0, 80)!, /misconfigured/);
});

test("rpcBudgetPerMin: 50 without a key, 900 with one, RPC_BUDGET_PER_MIN wins", () => {
  withEnv({ HIRO_API_KEY: undefined, RPC_BUDGET_PER_MIN: undefined }, () => assert.equal(rpcBudgetPerMin(), 50));
  withEnv({ HIRO_API_KEY: "k", RPC_BUDGET_PER_MIN: undefined }, () => assert.equal(rpcBudgetPerMin(), 900));
  withEnv({ HIRO_API_KEY: "k", RPC_BUDGET_PER_MIN: "300" }, () => assert.equal(rpcBudgetPerMin(), 300));
  withEnv({ HIRO_API_KEY: undefined, RPC_BUDGET_PER_MIN: "300" }, () => assert.equal(rpcBudgetPerMin(), 300));
});

test("rpcBudgetAlertPct: 80 by default, RPC_BUDGET_ALERT_PCT wins", () => {
  withEnv({ RPC_BUDGET_ALERT_PCT: undefined }, () => assert.equal(rpcBudgetAlertPct(), 80));
  withEnv({ RPC_BUDGET_ALERT_PCT: "50" }, () => assert.equal(rpcBudgetAlertPct(), 50));
});
