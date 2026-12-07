// Safety-event alerts through the live orchestrator (roadmap D1): which cycles ping fail, and
// what the ping body says. Unit tests of the pieces are in alerts.test.ts.

import { rec, world, resetHarness, runAgent, touchKill, KILL_FILE, baseWorld, outOfBandWorld, MID, LIVE } from "./agent-cli.harness.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { utimesSync } from "node:fs";

beforeEach(() => resetHarness());

const alertLines = () => rec.journal.filter((j) => j.type === "alerts");

test("a quiet cycle: ok, no body, no alerts line", async () => {
  await runAgent(LIVE);
  assert.deepEqual(rec.health, ["ok"]);
  assert.deepEqual(rec.healthBodies, [""]);
  assert.equal(alertLines().length, 0);
});

test("KILL: info while recent (ping ok, says so); fail once it has been on past KILL_ALERT_HOURS", async () => {
  resetHarness(outOfBandWorld());
  touchKill();
  await runAgent(LIVE);
  assert.deepEqual(rec.health, ["ok"], "a deliberate halt is not an alert");
  assert.match(rec.healthBodies[0], /info kill: KILL engaged for 0\.\d h \(alerts after 24 h\)/);

  resetHarness(outOfBandWorld());
  touchKill();
  const old = new Date(Date.now() - 25 * 3_600_000);
  utimesSync(KILL_FILE, old, old); // the file's own time: survives a restart
  await runAgent(LIVE);
  assert.deepEqual(rec.health, ["fail"]);
  assert.match(rec.healthBodies[0], /FAIL kill-long: KILL engaged for 25\.\d h/);
  assert.deepEqual(alertLines()[0].status, "fail");
});

test("a self-clearing halt alerts only once it persists for HALT_ALERT_CYCLES", async () => {
  resetHarness({ ...outOfBandWorld(), externalMid: MID * 1.1 });
  process.env.HALT_ALERT_CYCLES = "2";
  await runAgent([...LIVE, "--interval", "60"], { cycles: 3 });
  assert.deepEqual(rec.health, ["ok", "fail", "fail"]);
  assert.match(rec.healthBodies[0], /info safety-halt: price divergence 9\.09% .*\(cycle 1 of 2/);
  assert.match(rec.healthBodies[1], /FAIL safety-halt: price divergence 9\.09% .*\(for 2 cycles\)/);
});

test("an XYK transaction that aborts on chain pings fail", async () => {
  resetHarness(outOfBandWorld());
  world.txStatus = "abort_by_response";
  await runAgent(LIVE);
  assert.equal(rec.broadcasts.length, 1);
  assert.deepEqual(rec.health, ["fail"]);
  assert.match(rec.healthBodies[0], /FAIL xyk-abort: XYK swap-[xy]-for-[xy]: \S+ ended abort_by_response/);
});

test("a broadcast the node rejects pings fail", async () => {
  resetHarness(outOfBandWorld());
  world.wire = { error: "ConflictingNonceInMempool" };
  await runAgent(LIVE);
  assert.deepEqual(rec.health, ["fail"]);
  assert.match(rec.healthBodies[0], /FAIL xyk-abort: .*broadcast failed/);
});

test("--max-trades: the first cycle it blocks alerts once; later cycles carry it as info", async () => {
  resetHarness(outOfBandWorld());
  await runAgent([...LIVE, "--interval", "60", "--max-trades", "1"], { cycles: 3 });
  assert.equal(rec.broadcasts.length, 1, "one trade, then the cap");
  assert.deepEqual(rec.health, ["ok", "fail", "ok"], "the trade that reaches the cap is not itself the alert");
  assert.match(rec.healthBodies[1], /FAIL trade-cap: --max-trades 1 reached/);
  assert.match(rec.healthBodies[2], /info trade-cap/);
});

test("native STX below the fee reserve pings fail", async () => {
  resetHarness({ ...baseWorld(), nativeStxMicro: 10_000_000n }); // 10 STX < the 50 STX reserve
  await runAgent(LIVE);
  assert.deepEqual(rec.health, ["fail"]);
  assert.match(rec.healthBodies[0], /FAIL fee-reserve-low: native STX 10 is below the 50 STX fee reserve/);
});

test("low disk where the journal is written pings fail", async () => {
  process.env.DISK_MIN_FREE_MB = String(1e12); // more than any disk has
  await runAgent(LIVE);
  assert.deepEqual(rec.health, ["fail"]);
  assert.match(rec.healthBodies[0], /FAIL disk-low: \d+ MB free/);
});

test("journal lines that could not be written are reported on the next ping", async () => {
  rec.journalWriteFailures = { count: 2, last: "EACCES: permission denied" };
  await runAgent(LIVE);
  assert.deepEqual(rec.health, ["fail"]);
  assert.match(rec.healthBodies[0], /FAIL journal-write-failed: 2 journal line\(s\) not written \(last: EACCES/);
});

test("a wallet read that fails the consistency check alerts at once, with the reason (fold of #128 into D1)", async () => {
  resetHarness({ ...baseWorld(), accountNonce: 7n });
  world.onCycle = (n, w) => {
    if (n === 1) {
      w.yBase = 1_050_000_000n; w.nativeStxMicro = 1_050_000_000n; // a rise (allowed) that puts it out of band
      w.xBase = 99_000n; // 0.00001 sBTC fewer than cycle 1, with no transaction: the read is wrong
    }
  };
  await runAgent([...LIVE, "--interval", "60"], { cycles: 2 });
  assert.deepEqual(rec.health, ["ok", "fail"]);
  assert.match(rec.healthBodies[1], /FAIL read-inconsistent: balance fell with no transaction from this wallet \(nonce unchanged at 7\)/);
  // The same reason must not also appear as a generic safety-halt line.
  assert.doesNotMatch(rec.healthBodies[1], /safety-halt: wallet read inconsistent/);
});

test("an RPC budget over the alert threshold pings fail with the reason (fold of #129 into D1)", async () => {
  resetHarness(outOfBandWorld());
  process.env.RPC_BUDGET_PER_MIN = "1"; // the cycle's own requests are already >= 80% of this
  await runAgent(LIVE);
  assert.equal(rec.broadcasts.length, 1, "attention, not a gate: the rebalance still broadcast");
  assert.deepEqual(rec.health, ["fail"]);
  assert.match(rec.healthBodies[0], /FAIL rpc-budget: .*Stacks API requests in the last minute/);
});
