import { test } from "node:test";
import assert from "node:assert/strict";
import {
  pingStatus, redactSecrets, formatAlertBody, killEvent, haltEvents, xykAbortEvent, tradeCapEvent,
  feeReserveEvent, diskEvent, journalEvent, freeBytes, ALERT_BODY_MAX, type SafetyEvent,
} from "./alerts.js";

const info = (kind: string): SafetyEvent => ({ kind, severity: "info", detail: "d" });
const fail = (kind: string): SafetyEvent => ({ kind, severity: "fail", detail: "d" });

test("pingStatus: fail if any event needs a human", () => {
  assert.equal(pingStatus([]), "ok");
  assert.equal(pingStatus([info("kill")]), "ok");
  assert.equal(pingStatus([info("kill"), fail("xyk-abort")]), "fail");
});

test("redactSecrets: secret env values, the healthcheck URL, RPC endpoints and URL query strings never leave", () => {
  const env = {
    HEALTHCHECK_URL: "https://hc-ping.com/1234abcd-0000-4000-8000-feedfacecafe",
    METRICS_GIST_TOKEN: "ghp_abcdefghijklmnopqrstuvwxyz012345",
    STACKS_API_FALLBACKS: "https://node.example/key/s3cr3tpathkey, https://other.example/abcdefgh",
    STACKS_PRIVATE_KEY: "deadbeef".repeat(8),
    PAIR: "sbtc-stx", // not secret: kept
  };
  const text = [
    `ping https://hc-ping.com/1234abcd-0000-4000-8000-feedfacecafe/fail`,
    `token ghp_abcdefghijklmnopqrstuvwxyz012345 key ${"deadbeef".repeat(8)}`,
    `fetch https://node.example/key/s3cr3tpathkey/v2/info failed`,
    `GET https://api.example/v1/x?apikey=zzz&b=1 and https://user:pw@host.example/p`,
    `pair sbtc-stx`,
  ].join("\n");
  const out = redactSecrets(text, env);
  for (const secret of ["1234abcd-0000", "ghp_abc", "deadbeef", "s3cr3tpathkey", "apikey=zzz", "user:pw"]) assert.ok(!out.includes(secret), `${secret} leaked: ${out}`);
  assert.match(out, /<HEALTHCHECK_URL>\/fail/);
  assert.match(out, /<STACKS_API_FALLBACKS>\/v2\/info/);
  assert.match(out, /https:\/\/api\.example\/v1\/x\?…/);
  assert.match(out, /https:\/\/host\.example\/p/);
  assert.match(out, /pair sbtc-stx/);
});

test("redactSecrets: a partial quote of a URL secret still loses its key segment", () => {
  const env = { HEALTHCHECK_URL: "https://hc-ping.com/1234abcd-0000-4000-8000-feedfacecafe" };
  const out = redactSecrets("posted to http://127.0.0.1/1234abcd-0000-4000-8000-feedfacecafe/fail", env);
  assert.ok(!out.includes("1234abcd-0000"), out);
  assert.match(out, /<HEALTHCHECK_URL>\/fail/);
});

test("formatAlertBody: header, fail lines first, DRILL label, capped length", () => {
  const b = formatAlertBody([info("kill"), fail("xyk-abort")], { t: "2026-12-02T00:00:00Z" });
  assert.deepEqual(b.split("\n"), ["deepstack agent 2026-12-02T00:00:00Z", "FAIL xyk-abort: d", "info kill: d"]);
  assert.match(formatAlertBody([fail("disk-low")], { t: "t", drill: true }), /^DRILL \(not a real event\): deepstack agent t/);
  const long = formatAlertBody([{ kind: "x", severity: "fail", detail: "y".repeat(10_000) }], { t: "t" });
  assert.ok(long.length <= ALERT_BODY_MAX);
  assert.match(long, /…\(truncated\)$/);
});

test("killEvent: none, info while recent, fail past the threshold", () => {
  const now = Date.parse("2026-12-02T12:00:00Z");
  assert.equal(killEvent(null, now, 24), null);
  assert.equal(killEvent(now - 2 * 3_600_000, now, 24)?.severity, "info");
  const e = killEvent(now - 30 * 3_600_000, now, 24)!;
  assert.deepEqual([e.kind, e.severity], ["kill-long", "fail"]);
  assert.match(e.detail, /30\.0 h/);
});

test("haltEvents: KILL and baseline skipped; drawdown always fails; others fail only once they persist", () => {
  const reasons = ["manual kill-switch engaged", "drawdown baseline unusable: x", "session drawdown 16.00% > 15.00% limit", "price divergence 9.09% > 5.00% band (possible manipulation)"];
  assert.deepEqual(haltEvents(reasons, 1, 4).map((e) => [e.kind, e.severity]), [["drawdown-halt", "fail"], ["safety-halt", "info"]]);
  assert.deepEqual(haltEvents(reasons, 4, 4).map((e) => [e.kind, e.severity]), [["drawdown-halt", "fail"], ["safety-halt", "fail"]]);
  assert.deepEqual(haltEvents(["manual kill-switch engaged"], 9, 4), []);
});

test("xykAbortEvent: broadcast error and failed status fail; a refusal is info; nothing is nothing", () => {
  assert.equal(xykAbortEvent({ action: "swap-x-for-y", broadcastError: "ConflictingNonceInMempool" })?.severity, "fail");
  assert.match(xykAbortEvent({ action: "swap-x-for-y", txid: "0xab", status: "abort_by_post_condition" })!.detail, /0xab ended abort_by_post_condition/);
  assert.equal(xykAbortEvent({ action: "swap-x-for-y", txid: "0xab", status: "success" }), null);
  assert.equal(xykAbortEvent({ refused: "nonce check failed" })?.severity, "info");
  assert.equal(xykAbortEvent({}), null);
});

test("tradeCapEvent: only when live and reached; fail the first time, info after", () => {
  assert.equal(tradeCapEvent(false, 5, 1, false), null);
  assert.equal(tradeCapEvent(true, 0, 1, false), null);
  assert.equal(tradeCapEvent(true, 1, 1, false)?.severity, "fail");
  assert.equal(tradeCapEvent(true, 1, 1, true)?.severity, "info");
});

test("feeReserveEvent, diskEvent, journalEvent", () => {
  assert.equal(feeReserveEvent(50_000_000n, 50_000_000n), null);
  assert.equal(feeReserveEvent(49_999_999n, 50_000_000n)?.kind, "fee-reserve-low");
  assert.equal(diskEvent(600 * 1_048_576, 500), null);
  assert.equal(diskEvent(100 * 1_048_576, 500)?.kind, "disk-low");
  assert.deepEqual([diskEvent(null, 500)?.kind, diskEvent(null, 500)?.severity], ["disk-unknown", "info"]);
  assert.equal(journalEvent({ count: 0, last: "" }), null);
  assert.equal(journalEvent({ count: 3, last: "ENOSPC" })?.severity, "fail");
});

test("freeBytes: a directory that doesn't exist yet reads its nearest existing parent", () => {
  const n = freeBytes("/tmp/does-not-exist-d1/journal");
  assert.ok(typeof n === "number" && n > 0);
});

test("the drill sends one of each D1 alert, all as fail", async () => {
  const { DRILL_EVENTS } = await import("./alerts.js");
  const d1 = ["drawdown-halt", "safety-halt", "circuit-breaker", "kill-long", "xyk-abort", "trade-cap", "fee-reserve-low", "disk-low", "journal-write-failed", "read-inconsistent", "rpc-budget"];
  assert.deepEqual(DRILL_EVENTS.map((e) => e.kind).sort(), [...d1].sort());
  assert.ok(DRILL_EVENTS.every((e) => e.severity === "fail"));
});
