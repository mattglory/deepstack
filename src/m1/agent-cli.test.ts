// Integration tests for the live orchestrator (agent-cli.ts main()), through the harness in
// agent-cli.harness.ts. Every assertion is on recorded fakes: builder calls, the contract-call
// args those builders signed, wire-level broadcasts, journal lines and healthcheck pings.
// B4 / DSA-14.

import {
  rec, world, resetHarness, runAgent, loadAgent, touchKill, tickEntries,
  baseWorld, outOfBandWorld, belowMinWorld, WALLET, SWAP_CAP_Y, MID, LIVE, statePath,
} from "./agent-cli.harness.js";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Cl, PostConditionMode, type PostCondition } from "@stacks/transactions";
import { show, walletLines, XYK_POOL, SBTC } from "./post-conditions.testkit.js";
import { minusSlippage } from "./quotes.js";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { savePending } from "./dlmm-pending-state.js";
import { saveOwnerHolds } from "./owner-claims.js";

beforeEach(() => resetHarness());
// The fake global fetch throws on anything but the tx-status poll; also fail loudly here in
// case agent-cli ever swallows that error.
afterEach(() => {
  for (const u of rec.fetches) assert.match(u, /^https:\/\/rpc\.invalid\/extended\/v1\/tx\//, `unexpected network call: ${u}`);
});

const noBroadcast = () => {
  assert.equal(rec.builds.length, 0, "no builder called");
  assert.equal(rec.contractCalls.length, 0, "nothing signed");
  assert.equal(rec.broadcasts.length, 0, "nothing broadcast");
  assert.equal(rec.flash.length, 0, "no flash-rebalance");
};
const onlyTick = () => {
  const t = tickEntries();
  assert.equal(t.length, 1, "exactly one per-tick journal line");
  return t[0];
};

test("entrypoint guard: importing agent-cli does not start the agent", async () => {
  const agent = await loadAgent();
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.equal(typeof agent.main, "function");
  assert.equal(rec.getWallet, 0, "main() did not run on import");
  assert.equal(rec.journal.length, 0);
  assert.equal(rec.health.length, 0);
});

test("safety halt — divergence: zero broadcasts, halt journalled, healthcheck ok", async () => {
  resetHarness(outOfBandWorld()); // would trade if it were safe
  world.externalMid = MID * 1.1; // 9.09% > 5% band
  const r = await runAgent(LIVE);
  assert.equal(r.error, undefined);
  noBroadcast();
  const t = onlyTick();
  assert.equal(t.safe, false);
  assert.equal(t.mode, "live");
  assert.match((t.haltReasons as string[]).join(";"), /price divergence 9\.09%/);
  assert.equal(t.rebalance, undefined, "halted before the rebalance decision");
  assert.deepEqual(rec.health, ["ok"], "a halt is a completed cycle, not a failure ping");
});

test("safety halt — KILL file present: zero broadcasts, halt journalled", async () => {
  resetHarness(outOfBandWorld());
  touchKill();
  await runAgent(LIVE);
  noBroadcast();
  const t = onlyTick();
  assert.equal(t.safe, false);
  assert.deepEqual(t.haltReasons, ["manual kill-switch engaged"]);
  assert.deepEqual(rec.health, ["ok"]);
});

test("safety halt — session drawdown on cycle 2: zero broadcasts in either cycle", async () => {
  resetHarness(baseWorld()); // in band on cycle 1, so cycle 1 holds
  world.onCycle = (n, w) => {
    if (n === 1) { w.yBase = 100_000_000n; w.xBase = 50_000n; } // 250 → 150 STX portfolio: -40%
  };
  await runAgent([...LIVE, "--interval", "60"], { cycles: 2 });
  noBroadcast();
  const [t1, t2] = tickEntries();
  assert.equal(t1.safe, true);
  assert.equal(t2.safe, false);
  assert.match((t2.haltReasons as string[]).join(";"), /session drawdown 40\.00% > 15\.00% limit/);
  assert.equal(t2.rebalance, undefined);
  // A drawdown halt needs a human (roadmap D1): the halted cycle pings fail, with the reason.
  assert.deepEqual(rec.health, ["ok", "fail"]);
  assert.match(rec.healthBodies[1], /FAIL drawdown-halt: session drawdown 40\.00%/);
});

test("in band: hold, zero broadcasts", async () => {
  await runAgent(LIVE);
  noBroadcast();
  const t = onlyTick();
  assert.equal(t.safe, true);
  assert.equal((t.rebalance as { action: string }).action, "none");
  assert.match((t.rebalance as { reason: string }).reason, /within band/);
});

test("below the minimum trade size: hold, zero broadcasts", async () => {
  resetHarness(belowMinWorld());
  await runAgent(LIVE);
  noBroadcast();
  assert.deepEqual(onlyTick().rebalance, { action: "none", reason: "below minimum trade size" });
});

test("out of band, live gates open: exactly one capped swap with the expected min-out", async () => {
  resetHarness(outOfBandWorld());
  const r = await runAgent(LIVE);
  assert.equal(r.error, undefined);

  // What agent-cli asked the builder for: the capped amount (uncapped need is ~450 STX).
  assert.equal(rec.builds.length, 1);
  const b = rec.builds[0];
  assert.equal(b.fn, "buildSwapYForX");
  assert.equal(b.amount, SWAP_CAP_Y);
  assert.equal(b.opts.slippageBps, 100);
  assert.equal(b.opts.broadcast, true);
  assert.equal(b.opts.network, "mainnet");
  assert.equal(b.opts.feeMicroStx, 50_000n);
  assert.equal(b.opts.senderKey, WALLET.key);

  // What the builder signed from it: amount in, min-out = quote minus 1% slippage.
  assert.equal(rec.contractCalls.length, 1);
  const c = rec.contractCalls[0];
  assert.equal(c.functionName, "swap-y-for-x");
  assert.deepEqual(c.functionArgs[3], Cl.uint(SWAP_CAP_Y));
  assert.deepEqual(c.functionArgs[4], Cl.uint(minusSlippage(world.swapYForXQuote, 100)));
  assert.deepEqual(c.functionArgs[4], Cl.uint(48_510n));
  // C3 / DSA-09: Deny, the STX input capped, every other wallet asset ≤ 0, the pool's sBTC payout ≥ min-dx.
  assert.equal(c.postConditionMode, PostConditionMode.Deny);
  assert.deepEqual(show(c.postConditions as PostCondition[]), [
    ...walletLines(WALLET.address, [["STX", SWAP_CAP_Y]]),
    `${XYK_POOL} gte 48510 ${SBTC}`,
  ]);

  assert.equal(rec.broadcasts.length, 1);
  assert.deepEqual(rec.fetches, ["https://rpc.invalid/extended/v1/tx/0xfeedbeef"], "confirmation polled");
  assert.deepEqual(rec.nonceChecks, [WALLET.address]);
  const t = onlyTick();
  assert.equal(t.action, "swap-y-for-x");
  assert.equal(t.txid, "0xfeedbeef");
  assert.equal(t.status, "success");
  assert.deepEqual(rec.health, ["ok"]);
});

test("not live: decides the swap but broadcasts nothing (no --live, and --live without --yes-mainnet)", async () => {
  for (const args of [[], ["--live"]]) {
    resetHarness(outOfBandWorld());
    await runAgent(args);
    noBroadcast();
    assert.deepEqual(rec.nonceChecks, [], "nonce check only runs when a broadcast is possible");
    const t = onlyTick();
    assert.equal(t.mode, "observe");
    assert.equal((t.rebalance as { action: string }).action, "swap-y-for-x");
    assert.ok(rec.logs.includes("  observe mode — not executing"), `args ${args}`);
  }
});

test("nonce safety failure: refused, zero broadcasts", async () => {
  resetHarness(outOfBandWorld());
  world.nonce = { safe: false, reason: "pending tx at nonce 7" };
  await runAgent(LIVE);
  noBroadcast();
  const t = onlyTick();
  assert.equal(t.safe, true);
  assert.equal(t.refused, "pending tx at nonce 7");
});

test("C8: KILL created after the decision is caught by the re-check right before broadcast", async () => {
  resetHarness(outOfBandWorld());
  let decided = 0;
  world.afterDecide = (d) => {
    if (d.action !== "none") { decided++; touchKill(); }
  };
  await runAgent(LIVE);
  assert.equal(decided, 1, "the swap was decided");
  noBroadcast();
  const t = onlyTick();
  assert.equal(t.safe, true, "the cycle's safety gate passed: KILL did not exist yet");
  assert.equal(t.refused, "kill switch engaged");
});

test("trade count and --max-trades: a lifetime cap, persisted across restarts (C1)", async () => {
  resetHarness(outOfBandWorld()); // fakes never move the inventory, so every cycle wants the swap
  const args = [...LIVE, "--interval", "60", "--max-trades", "2"];
  const agent = await loadAgent();
  await runAgent(args, { cycles: 3, agent });
  assert.equal(rec.broadcasts.length, 2, "--max-trades 2 caps successful trades at 2");
  assert.deepEqual(tickEntries().map((t) => t.mode), ["live", "live", "observe"]);
  assert.ok(rec.logs.includes("\n(reached --max-trades 2; observe-only now)"));

  // C1 / DSA-07: a restarted process (fresh module instance, state files kept) remembers the
  // 2 trades: the same --max-trades 2 leaves no budget ...
  resetHarness(outOfBandWorld(), { keepState: true });
  await runAgent([...LIVE, "--max-trades", "2"]);
  assert.equal(rec.broadcasts.length, 0, "restart did not re-arm the lifetime budget");
  assert.equal(onlyTick().mode, "observe");
  assert.deepEqual(JSON.parse(readFileSync(statePath("XYK_TRADES_STATE_PATH"), "utf8")), { trades: 2 });
  // ... and a raised ceiling allows exactly the difference (60 - N in production).
  resetHarness(outOfBandWorld(), { keepState: true });
  await runAgent([...LIVE, "--max-trades", "3"]);
  assert.equal(rec.broadcasts.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(statePath("XYK_TRADES_STATE_PATH"), "utf8")), { trades: 3 });

  // A failed broadcast does not count as a trade.
  resetHarness(outOfBandWorld());
  world.wire = { error: "ConflictingNonceInMempool" };
  await runAgent([...LIVE, "--interval", "60", "--max-trades", "1"], { cycles: 2 });
  assert.equal(rec.broadcasts.length, 2, "both cycles still live: nothing succeeded");
  assert.deepEqual(tickEntries().map((t) => t.mode), ["live", "live"]);
});

test("C1: an unreadable trade-count file fails closed: observe-only, file left for a human", async () => {
  resetHarness(outOfBandWorld());
  writeFileSync(statePath("XYK_TRADES_STATE_PATH"), "{ not json");
  await runAgent([...LIVE, "--max-trades", "60"]);
  noBroadcast();
  assert.equal(onlyTick().mode, "observe");
  assert.equal(readFileSync(statePath("XYK_TRADES_STATE_PATH"), "utf8"), "{ not json");
});

// Portfolio in baseWorld: 0.001 sBTC (100 STX) + 150 STX = 250 STX. yBase 100 STX → 200 (-20%).
const down20 = () => ({ ...baseWorld(), yBase: 100_000_000n, nativeStxMicro: 100_000_000n });
const baselineFile = () => JSON.parse(readFileSync(statePath("DRAWDOWN_BASELINE_PATH"), "utf8"));

test("C1: the drawdown baseline survives a restart: a loss before the restart still halts", async () => {
  await runAgent(LIVE); // first process: baseline 250
  assert.equal(onlyTick().safe, true);

  resetHarness(down20(), { keepState: true }); // restart after a 20% loss
  await runAgent(LIVE);
  noBroadcast();
  const t = onlyTick();
  assert.equal(t.safe, false, "restart did not re-baseline at the post-loss value");
  assert.match((t.haltReasons as string[]).join(";"), /session drawdown 20\.00% > 15\.00% limit/);
  const b = baselineFile();
  assert.equal(b.portfolioY, 250, "baseline unchanged");
  assert.equal(b.pair, "sbtc-stx");
  assert.equal(b.wallet, WALLET.address);
});

test("R3-1: every new drawdown baseline is journalled, including a re-baseline after the file is deleted", async () => {
  await runAgent(LIVE); // fresh install: baseline 250
  assert.equal(rec.journal.filter((e) => e.type === "drawdown-baseline-set").length, 1);
  resetHarness(down20(), { keepState: true });
  await runAgent(LIVE); // restart, baseline kept: no new record
  assert.equal(rec.journal.filter((e) => e.type === "drawdown-baseline-set").length, 0);
  rmSync(statePath("DRAWDOWN_BASELINE_PATH")); // the documented operator reset
  resetHarness(down20(), { keepState: true });
  await runAgent(LIVE);
  const set = rec.journal.filter((e) => e.type === "drawdown-baseline-set");
  assert.equal(set.length, 1, "the reset left a record");
  assert.equal(set[0].portfolioY, 200);
});

test("C1: an owner withdrawal recorded after the baseline is added back: no false halt, no reset", async () => {
  await runAgent(LIVE); // baseline 250, taken now
  writeFileSync(statePath("CAPITAL_FLOWS_PATH"), JSON.stringify([
    { t: new Date(Date.now() + 60_000).toISOString(), txid: "0xw1", stx: -50, note: "owner withdrawal" },
  ]));
  resetHarness(down20(), { keepState: true }); // 200 now + 50 withdrawn = 250: no drawdown
  await runAgent(LIVE);
  assert.equal(onlyTick().safe, true);
  assert.equal(baselineFile().portfolioY, 250, "the withdrawal did not reset the baseline");
});

test("a capital-flow record with no amount halts instead of hiding a loss (XYK and DLMM), and alerts", async () => {
  await runAgent(LIVE); // baseline 250, taken now
  writeFileSync(statePath("CAPITAL_FLOWS_PATH"), JSON.stringify([
    { t: new Date(Date.now() + 60_000).toISOString(), txid: "0xbad", note: "no stx amount" },
  ]));
  resetHarness(down20(), { keepState: true }); // a 20% loss: over the 15% limit
  Object.assign(process.env, { DLMM_OBSERVE_PAIR: "sbtc-usdcx", DLMM_LIVE: "1" });
  await runAgent(LIVE);
  noBroadcast();
  const t = onlyTick();
  assert.equal(t.safe, false);
  assert.match((t.haltReasons as string[]).join(";"), /drawdown cannot be checked/);
  assert.equal(rec.recenter[0].live, false, "DLMM gated by the same halt");
  assert.deepEqual(rec.health, ["fail"]);
  assert.match(rec.healthBodies[0], /FAIL drawdown-halt: drawdown cannot be checked/);
});

test("C1: a recorded key rotation carries the baseline to the new wallet; an unrecorded wallet change halts", async () => {
  const OLD = "SP000000000000000000002Q6VF78";
  const stored = { portfolioY: 250, t: "2026-11-01T00:00:00.000Z", pair: "sbtc-stx", wallet: OLD };
  writeFileSync(statePath("DRAWDOWN_BASELINE_PATH"), JSON.stringify(stored));
  writeFileSync(statePath("WALLET_MIGRATIONS_PATH"), JSON.stringify([
    { t: "2026-11-02T00:00:00.000Z", from: OLD, to: WALLET.address, txids: [], note: "key rotation" },
  ]));
  resetHarness(down20(), { keepState: true });
  await runAgent(LIVE);
  let t = onlyTick();
  assert.equal(t.safe, false, "the migrated wallet is measured against the carried baseline");
  assert.match((t.haltReasons as string[]).join(";"), /session drawdown 20\.00%/);
  assert.equal(baselineFile().portfolioY, 250);
  assert.equal(baselineFile().wallet, WALLET.address, "re-keyed to the new wallet");

  // Same file, no recorded rotation: a different agent's baseline — halt, never silently reset.
  writeFileSync(statePath("DRAWDOWN_BASELINE_PATH"), JSON.stringify(stored));
  rmSync(statePath("WALLET_MIGRATIONS_PATH"));
  resetHarness(outOfBandWorld(), { keepState: true });
  await runAgent(LIVE);
  noBroadcast();
  t = onlyTick();
  assert.equal(t.safe, false);
  assert.match((t.haltReasons as string[]).join(";"), /drawdown baseline unusable: baseline is for wallet SP000000000000000000002Q6VF78/);
  assert.deepEqual(baselineFile(), stored, "file left untouched for a human");
});

test("C1: an unreadable drawdown baseline fails closed: halt (XYK and DLMM), file left for a human", async () => {
  resetHarness(outOfBandWorld());
  Object.assign(process.env, { DLMM_OBSERVE_PAIR: "sbtc-usdcx", DLMM_LIVE: "1" });
  writeFileSync(statePath("DRAWDOWN_BASELINE_PATH"), "{ not json");
  await runAgent(LIVE);
  noBroadcast();
  const t = onlyTick();
  assert.equal(t.safe, false);
  assert.match((t.haltReasons as string[]).join(";"), /drawdown baseline unusable/);
  assert.equal(rec.recenter[0].live, false, "DLMM gated by the same halt");
  assert.equal(readFileSync(statePath("DRAWDOWN_BASELINE_PATH"), "utf8"), "{ not json");
});

test("DLMM step: invoked per DLMM_OBSERVE_PAIR, live flag per DLMM_LIVE / --live / safety", async () => {
  const PAIR = "sbtc-usdcx";
  const run = async (env: Record<string, string>, args: string[], w = baseWorld()) => {
    resetHarness(w);
    Object.assign(process.env, env);
    await runAgent(args);
    return rec.recenter;
  };

  assert.equal((await run({}, LIVE)).length, 0, "no DLMM_OBSERVE_PAIR → no DLMM step");

  let r = await run({ DLMM_OBSERVE_PAIR: PAIR }, LIVE);
  assert.equal(r.length, 1);
  assert.equal(r[0].live, false, "DLMM_LIVE unset → observe");
  assert.equal(r[0].cfg.pair, PAIR);
  assert.equal(rec.journal.find((e) => e.type === "dlmm-observe")?.pair, PAIR);

  r = await run({ DLMM_OBSERVE_PAIR: PAIR, DLMM_LIVE: "1" }, []);
  assert.equal(r[0].live, false, "DLMM_LIVE=1 without --live → observe");

  r = await run({ DLMM_OBSERVE_PAIR: PAIR, DLMM_LIVE: "1" }, ["--live"]);
  assert.equal(r[0].live, false, "DLMM_LIVE=1 with --live but no --yes-mainnet → observe");

  const diverged = { ...baseWorld(), externalMid: MID * 1.1 };
  r = await run({ DLMM_OBSERVE_PAIR: PAIR, DLMM_LIVE: "1" }, LIVE, diverged);
  assert.equal(r[0].live, false, "unsafe cycle → observe");

  r = await run({ DLMM_OBSERVE_PAIR: PAIR, DLMM_LIVE: "1" }, LIVE);
  assert.equal(r[0].live, true, "all gate terms open → live");
  assert.ok(rec.journal.some((e) => e.type === "dlmm-recenter"));
  assert.deepEqual(rec.health, ["ok"]);
  noBroadcast(); // the XYK leg was in band; DLMM broadcasts are recenterOnce's (faked) business
});

test("extra DLMM pairs: run after the primary; live only with DLMM_LIVE + DLMM_EXTRA_LIVE + the pair's own target", async () => {
  const run = async (env: Record<string, string>) => {
    resetHarness(baseWorld());
    Object.assign(process.env, { DLMM_OBSERVE_PAIR: "sbtc-usdcx", DLMM_EXTRA_PAIRS: "stx-sbtc", DLMM_LIVE: "1", ...env });
    await runAgent(LIVE);
    return rec.recenter;
  };
  let r = await run({});
  assert.deepEqual(r.map((x) => x.cfg.pair), ["sbtc-usdcx", "stx-sbtc"]);
  assert.equal(r[0].live, true, "the primary is unchanged");
  assert.equal(r[1].live, false, "no DLMM_EXTRA_LIVE → the extra pair observes");

  r = await run({ DLMM_EXTRA_LIVE: "1" });
  assert.equal(r[1].live, false, "no DLMM_TARGET_USD__STX_SBTC → observe; the primary's target is never borrowed");

  r = await run({ DLMM_EXTRA_LIVE: "1", DLMM_TARGET_USD__STX_SBTC: "800" });
  assert.equal(r[1].live, true);
  assert.equal(r[1].cfg.targetUsd, 800);
  assert.ok(rec.journal.some((e) => e.type === "dlmm-recenter" && e.pair === "stx-sbtc"));

  r = await run({ DLMM_EXTRA_LIVE: "1", DLMM_EXTRA_PAIRS: "nope" });
  assert.deepEqual(r.map((x) => x.cfg.pair), ["sbtc-usdcx"], "a bad extra-pair list skips only the extras");
  assert.deepEqual(rec.health, ["fail"], "and alerts");
  noBroadcast();
});

test("DLMM live attempt that fails: healthcheck pings fail, fail streak persisted", async () => {
  resetHarness(baseWorld());
  Object.assign(process.env, { DLMM_OBSERVE_PAIR: "sbtc-usdcx", DLMM_LIVE: "1" });
  world.recenterResult = { ...world.recenterResult, action: "recenter", executed: false };
  await runAgent(LIVE);
  assert.equal(rec.recenter[0].live, true);
  assert.deepEqual(rec.health, ["fail"]);
  assert.equal(rec.journal.find((e) => e.type === "dlmm-recenter")?.dlmmFailStreak, 1);
  assert.deepEqual(JSON.parse(readFileSync(process.env.DLMM_FAILSTREAK_STATE_PATH!, "utf8")), { dlmmFailStreak: 1, dlmmRecenters: 0 });
});

test("C2 cycle watchdog: an over-long cycle pings fail + is journalled; no overlapping cycle until it finishes", async () => {
  resetHarness(baseWorld());
  process.env.CYCLE_TIMEOUT_MS = "120000"; // 2 min (default 45 min); interval 60 s
  let release!: () => void;
  world.hang = new Promise<void>((r) => (release = r));
  let poolReads = 0;
  world.onCycle = () => void poolReads++;
  const agent = await loadAgent();
  const args = [...LIVE, "--interval", "60"];

  // Cycle 1 hangs in its market read. At 2 min the watchdog reports it; the next interval
  // finds it still running and skips instead of starting a second cycle beside it.
  await runAgent(args, { cycles: 2, agent });
  assert.deepEqual(rec.health, ["fail", "fail"]);
  assert.equal(rec.journal.filter((e) => e.type === "cycle-timeout").length, 1);
  assert.equal(rec.journal.filter((e) => e.type === "cycle-skipped").length, 1);
  assert.equal(poolReads, 1, "no second cycle started while the first was in flight");
  assert.equal(tickEntries().length, 0);

  // The stuck cycle is not abandoned: once it finishes, it completes normally (its own ping) ...
  world.hang = undefined;
  release();
  await runAgent(args, { cycles: 1, agent, resume: true });
  assert.equal(rec.health[2], "ok");
  assert.equal(tickEntries().length, 1);
  assert.ok(rec.journal.some((e) => e.type === "cycle-late-finish"));
  // ... and the following interval runs a fresh cycle again.
  await runAgent(args, { cycles: 1, agent, resume: true });
  assert.equal(poolReads, 2);
  assert.deepEqual(rec.health.slice(3), ["ok"]);
  assert.equal(tickEntries().length, 2);
});

test("R3-2: a malformed or out-of-range CYCLE_TIMEOUT_MS refuses to start instead of firing every ~1 ms", async () => {
  for (const bad of ["45m", "1", "0", "-5", "3000000000", "1.5e6x"]) {
    resetHarness(baseWorld());
    process.env.CYCLE_TIMEOUT_MS = bad;
    const r = await runAgent(LIVE);
    assert.match(String(r.error?.message), /CYCLE_TIMEOUT_MS must be/, bad);
    noBroadcast();
  }
  delete process.env.CYCLE_TIMEOUT_MS;
});

test("risk-state files that need a human (unreadable / unrelated wallet / corrupt breakers) halt AND alert: ping fail, journal risk-state-unreadable", async () => {
  const OTHER = { portfolioY: 250, t: "2026-11-01T00:00:00.000Z", pair: "sbtc-stx", wallet: "SP000000000000000000002Q6VF78" };
  const cases: [string, () => void][] = [
    ["xyk trades unreadable", () => writeFileSync(statePath("XYK_TRADES_STATE_PATH"), "{ not json")],
    ["baseline unreadable", () => writeFileSync(statePath("DRAWDOWN_BASELINE_PATH"), "{ not json")],
    ["baseline for an unrelated wallet", () => writeFileSync(statePath("DRAWDOWN_BASELINE_PATH"), JSON.stringify(OTHER))],
    ["dlmm failstreak corrupt", () => writeFileSync(statePath("DLMM_FAILSTREAK_STATE_PATH"), "{ not json")],
    ["flash failstreak corrupt", () => writeFileSync(statePath("FLASH_FAILSTREAK_STATE_PATH"), "{ not json")],
  ];
  // In band, so no case would broadcast anyway (the halting itself is covered by the C1 tests;
  // a corrupt DLMM/flash breaker file only shuts its own path).
  for (const [name, breakIt] of cases) {
    resetHarness(baseWorld());
    breakIt();
    await runAgent(LIVE);
    assert.deepEqual(rec.health, ["fail"], name);
    const t = onlyTick();
    assert.equal(t.alert, "risk-state-unreadable", name);
    assert.ok((t.riskStateProblems as string[]).length >= 1, name);
  }
  // Ordinary safety halts are unchanged: still "ok", no risk-state alert.
  resetHarness({ ...outOfBandWorld(), externalMid: MID * 1.1 });
  await runAgent(LIVE);
  assert.deepEqual(rec.health, ["ok"]);
  assert.equal(onlyTick().alert, undefined);
});

test("reservation stage 2: enforced by default; with no claims the XYK sizes exactly as before", async () => {
  resetHarness(baseWorld());
  await runAgent(LIVE);
  const e = rec.journal.find((j) => j.type === "reservation");
  assert.ok(e, "a reservation record each cycle");
  assert.equal(e.mode, "enforce-xyk");
  assert.deepEqual(e.claims, [], "no pending re-add: no claims");
  assert.equal(e.differs, false, "with no claims the XYK's share is exactly what it used before");
  assert.deepEqual(e.problems, []);
  assert.equal(e.alert, undefined);
  assert.deepEqual(rec.health, ["ok"]);
  // ...and it still trades when out of band (the share is the whole tradable inventory).
  resetHarness(outOfBandWorld());
  await runAgent(LIVE);
  assert.equal(rec.broadcasts.length, 1, "out of band with no claims: the XYK rebalances as before");
});

test("reservation: RESERVATION_MODE=shadow only logs", async () => {
  resetHarness(baseWorld());
  process.env.RESERVATION_MODE = "shadow";
  await runAgent(LIVE);
  assert.equal(rec.journal.find((j) => j.type === "reservation")?.mode, "shadow");
});

test("reservation: an over-claim with no transaction of ours to explain it alerts, and nothing trades", async () => {
  // A pending re-add claiming 10x the sBTC in the wallet: an external transfer or a bug.
  resetHarness(outOfBandWorld());
  savePending({ pair: "sbtc-usdcx", xBase: world.xBase * 10n, yBase: 0n, before: { x: 0, y: 0 }, t: "2026-11-24T00:00:00Z", abortedSwaps: 0 }, statePath("DLMM_PENDING_STATE_PATH"));
  await runAgent(LIVE);
  const e = rec.journal.find((j) => j.type === "reservation")!;
  assert.match((e.problems as string[])[0], /over-claim .*no venue may spend it/);
  assert.equal(e.alert, "reservation");
  assert.deepEqual(rec.health, ["fail"]);
  assert.equal(rec.broadcasts.length, 0);
});

test("owner claim: a hold on the XYK's tokens stops it trading them (the 2026-11-24 wind-down case)", async () => {
  // Out of band, the XYK would rebalance (see the stage 2 test). Hold all of its tradable STX and sBTC.
  resetHarness(outOfBandWorld());
  const sbtcKey = "SM3VDXK3WZZSA84XXFKAFAF15NNZX32CTSG82JFQ4.sbtc-token::sbtc-token";
  saveOwnerHolds([
    { id: "h1", t: "2026-11-24T08:37:00Z", asset: sbtcKey, amount: world.xBase.toString(), note: "DLMM wind-down" },
    { id: "h2", t: "2026-11-24T08:37:00Z", asset: "STX", amount: (world.nativeStxMicro - 50_000_000n > 0n ? world.nativeStxMicro - 50_000_000n : 0n).toString() },
  ], statePath("OWNER_HOLDS_PATH"));
  await runAgent(LIVE);
  const e = rec.journal.find((j) => j.type === "reservation")!;
  assert.equal((e.claims as { venue: string }[]).filter((c) => c.venue === "owner").length >= 1, true);
  assert.deepEqual(e.problems, []);
  assert.equal(rec.broadcasts.length, 0, "the XYK may not trade the owner's tokens");
});

test("owner claim: an unallocated recorded deposit is the owner's; an allocated one is not", async () => {
  resetHarness(outOfBandWorld());
  const dep = (allocated?: string) => [{ t: "2026-10-27T08:47:21.000Z", txid: "0xdep", stx: 1_000_000, note: "owner deposit", ...(allocated ? { allocated } : {}) }];
  writeFileSync(statePath("CAPITAL_FLOWS_PATH"), JSON.stringify(dep()));
  await runAgent(LIVE);
  let e = rec.journal.find((j) => j.type === "reservation")!;
  assert.match((e.problems as string[]).join(" "), /over-claim on STX/, "1M STX claimed, far more than the wallet: nothing trades STX");
  resetHarness(outOfBandWorld());
  writeFileSync(statePath("CAPITAL_FLOWS_PATH"), JSON.stringify(dep("dlmm")));
  await runAgent(LIVE);
  e = rec.journal.find((j) => j.type === "reservation")!;
  assert.deepEqual(e.problems, [], "allocated to the DLMM: not an owner claim");
});

// rpc-budget.ts (D2): the cycle's Stacks API spend is measured at the end of the cycle; over the
// alert threshold it is journaled and the healthcheck pings fail. Attention, not a gate.
test("rpc budget: usage over the alert threshold journals why and pings fail, without stopping the trade", async () => {
  resetHarness(outOfBandWorld());
  process.env.RPC_BUDGET_PER_MIN = "1"; // the cycle's own requests are already >= 80% of this
  await runAgent(LIVE);
  assert.equal(rec.broadcasts.length, 1, "the alert is attention, not a gate: the rebalance still broadcast");
  const e = rec.journal.find((j) => j.type === "rpc-budget");
  assert.ok(e, "rpc-budget alert journaled");
  assert.match(String(e!.reason), /Stacks API requests in the last minute/);
  assert.match(String(e!.reason), /80% of the 1\/min budget/);
  assert.equal(typeof e!.requests, "number");
  assert.deepEqual(rec.health, ["fail"]);
});

test("rpc budget: a quiet cycle under the default budget journals nothing and pings ok", async () => {
  resetHarness(outOfBandWorld());
  await runAgent(LIVE);
  assert.equal(rec.journal.filter((j) => j.type === "rpc-budget").length, 0);
  assert.deepEqual(rec.health, ["ok"]);
});

// read-consistency.ts: a balance can only fall through a transaction this wallet signed.
const readCheckWorld = () => ({ ...baseWorld(), accountNonce: 7n });
const outOfBandWithLessSbtc = (w: typeof world) => {
  w.yBase = 1_050_000_000n; w.nativeStxMicro = 1_050_000_000n; // a rise (allowed) that puts it out of band
  w.xBase = 99_000n; // 0.00001 sBTC fewer than cycle 1
};

test("read check: a balance that fell with an unchanged nonce blocks trading, journals why and pings fail", async () => {
  resetHarness(readCheckWorld()); // cycle 1 in band: holds and becomes the trusted read
  world.onCycle = (n, w) => { if (n === 1) outOfBandWithLessSbtc(w); };
  await runAgent([...LIVE, "--interval", "60"], { cycles: 2 });
  noBroadcast();
  const [t1, t2] = tickEntries();
  assert.equal(t1.safe, true);
  assert.equal(t2.safe, false);
  assert.match((t2.haltReasons as string[]).join(";"), /wallet read inconsistent: balance fell with no transaction from this wallet \(nonce unchanged at 7\): sBTC 100000 → 99000/);
  assert.equal(rec.journal.filter((j) => j.type === "read-inconsistent").length, 1);
  assert.deepEqual(rec.health, ["ok", "fail"]);
});

test("read check: the same fall after the nonce advanced is explained, and the agent trades", async () => {
  resetHarness(readCheckWorld());
  world.onCycle = (n, w) => { if (n === 1) { outOfBandWithLessSbtc(w); w.accountNonce = 8n; } };
  await runAgent([...LIVE, "--interval", "60"], { cycles: 2 });
  assert.equal(rec.journal.filter((j) => j.type === "read-inconsistent").length, 0);
  assert.equal(tickEntries()[1].safe, true);
  assert.equal(rec.broadcasts.length, 1);
});

test("read check: a nonce that went backwards blocks trading", async () => {
  resetHarness(readCheckWorld());
  world.onCycle = (n, w) => { if (n === 1) { w.yBase = 1_050_000_000n; w.nativeStxMicro = 1_050_000_000n; w.accountNonce = 6n; } };
  await runAgent([...LIVE, "--interval", "60"], { cycles: 2 });
  noBroadcast();
  assert.match((tickEntries()[1].haltReasons as string[]).join(";"), /account nonce went backwards \(7 → 6\)/);
});

test("read check: off when reads are not pinned to a block (no nonce read at all)", async () => {
  resetHarness(baseWorld()); // accountNonce unset: currentChainTip() is undefined
  world.onCycle = (n, w) => { if (n === 1) outOfBandWithLessSbtc(w); };
  await runAgent([...LIVE, "--interval", "60"], { cycles: 2 });
  assert.equal(rec.journal.filter((j) => j.type === "read-inconsistent").length, 0);
  assert.equal(rec.broadcasts.length, 1);
});
