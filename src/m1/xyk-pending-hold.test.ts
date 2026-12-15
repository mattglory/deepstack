import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { savePending, clearPending, pendingStatePath, xykHoldReasonForPendingReadd, otherPairPendingHoldReason } from "./dlmm-pending-state.js";

test("XYK holds while a DLMM re-add is pending, and only then (2026-11-15 incident)", () => {
  const path = join(mkdtempSync(join(tmpdir(), "xyk-hold-")), "dlmm-pending-readd.json");
  assert.equal(xykHoldReasonForPendingReadd([path]), null, "no pending re-add: the XYK step may trade");
  savePending({ pair: "sbtc-usdcx", xBase: 4_118_337n, yBase: 595_848_263n, before: { x: 0.05064562, y: 0 }, t: "2026-11-14T22:25:32.546Z", abortedSwaps: 3 }, path);
  assert.match(xykHoldReasonForPendingReadd([path]) ?? "", /DLMM re-add is pending \(sbtc-usdcx/);
  clearPending(path);
  assert.equal(xykHoldReasonForPendingReadd([path]), null, "finished or abandoned: trading resumes");
});

test("XYK also holds when the pending re-add file exists but cannot be read (fail closed)", () => {
  const path = join(mkdtempSync(join(tmpdir(), "xyk-hold-")), "dlmm-pending-readd.json");
  writeFileSync(path, '{"pair":"sbtc-usdcx","xBase":"4118');
  assert.match(xykHoldReasonForPendingReadd([path]) ?? "", /cannot be read/);
});

// R89-1: the hold used to read only the primary pair's file. An extra stx-sbtc pair's withdrawn
// tokens are STX and sBTC — exactly the XYK pool's two tokens — so its pending re-add must hold
// the XYK step too. This is the probe from the review, now as a regression test.
test("R89-1: a pending re-add of an EXTRA pair holds the XYK step", () => {
  const dir = mkdtempSync(join(tmpdir(), "xyk-hold-"));
  process.env.DLMM_PENDING_STATE_PATH = join(dir, "dlmm-pending-readd.json");
  process.env.DLMM_OBSERVE_PAIR = "sbtc-usdcx";
  process.env.DLMM_EXTRA_PAIRS = "stx-sbtc";
  try {
    assert.equal(xykHoldReasonForPendingReadd(), null, "no pending re-add anywhere: the XYK step may trade");
    const extraPath = pendingStatePath("stx-sbtc");
    savePending({ pair: "stx-sbtc", xBase: 10_000_000n, yBase: 500_000n, before: { x: 10, y: 0.005 }, t: "2026-11-16T10:00:00.000Z", abortedSwaps: 3 }, extraPath);
    assert.match(xykHoldReasonForPendingReadd() ?? "", /DLMM re-add is pending \(stx-sbtc/, "the extra pair's pending re-add holds the XYK step");
    clearPending(extraPath);
    assert.equal(xykHoldReasonForPendingReadd(), null);
  } finally {
    delete process.env.DLMM_PENDING_STATE_PATH;
    delete process.env.DLMM_OBSERVE_PAIR;
    delete process.env.DLMM_EXTRA_PAIRS;
  }
});

test("R89-1: an unreadable EXTRA pair pending file holds the XYK step (fail closed)", () => {
  const dir = mkdtempSync(join(tmpdir(), "xyk-hold-"));
  process.env.DLMM_PENDING_STATE_PATH = join(dir, "dlmm-pending-readd.json");
  process.env.DLMM_OBSERVE_PAIR = "sbtc-usdcx";
  process.env.DLMM_EXTRA_PAIRS = "stx-sbtc";
  try {
    writeFileSync(pendingStatePath("stx-sbtc"), '{"pair":"stx-sbtc","xBase":"10');
    assert.match(xykHoldReasonForPendingReadd() ?? "", /cannot be read/);
  } finally {
    delete process.env.DLMM_PENDING_STATE_PATH;
    delete process.env.DLMM_OBSERVE_PAIR;
    delete process.env.DLMM_EXTRA_PAIRS;
  }
});

test("R89-1: an invalid pair configuration holds the XYK step rather than guess (fail closed)", () => {
  process.env.DLMM_EXTRA_PAIRS = "stx-sbtc"; // extras without a primary: extraDlmmPairs() throws
  try {
    assert.match(xykHoldReasonForPendingReadd() ?? "", /cannot tell which DLMM pairs/);
  } finally {
    delete process.env.DLMM_EXTRA_PAIRS;
  }
});

// The same rule inside the DLMM step: a pair's recenter or open holds while ANOTHER pair's
// re-add is pending; its own pending file is the resume path's concern, not this check's.
test("R89-1: a pair holds its recenter/open while another pair's re-add is pending", () => {
  const dir = mkdtempSync(join(tmpdir(), "xyk-hold-"));
  process.env.DLMM_PENDING_STATE_PATH = join(dir, "dlmm-pending-readd.json");
  process.env.DLMM_OBSERVE_PAIR = "sbtc-usdcx";
  process.env.DLMM_EXTRA_PAIRS = "stx-sbtc";
  try {
    const ownPath = pendingStatePath("stx-sbtc");
    assert.equal(otherPairPendingHoldReason(ownPath), null, "nothing pending anywhere");
    savePending({ pair: "stx-sbtc", xBase: 10_000_000n, yBase: 500_000n, before: { x: 10, y: 0.005 }, t: "2026-11-16T10:00:00.000Z", abortedSwaps: 0 }, ownPath);
    assert.equal(otherPairPendingHoldReason(ownPath), null, "a pair's OWN pending re-add does not hold it (the resume path handles it)");
    savePending({ pair: "sbtc-usdcx", xBase: 4_118_337n, yBase: 595_848_263n, before: { x: 0.05, y: 0 }, t: "2026-11-16T11:00:00.000Z", abortedSwaps: 0 }, pendingStatePath("sbtc-usdcx"));
    assert.match(otherPairPendingHoldReason(ownPath) ?? "", /sbtc-usdcx pair's re-add is pending/, "the primary's pending re-add holds the extra pair");
    assert.match(otherPairPendingHoldReason(pendingStatePath("sbtc-usdcx")) ?? "", /stx-sbtc pair's re-add is pending/, "and the extra pair's holds the primary");
    clearPending(ownPath);
    clearPending(pendingStatePath("sbtc-usdcx"));
    writeFileSync(ownPath, '{"pair":"stx-sbtc","xBase":"10');
    assert.match(otherPairPendingHoldReason(pendingStatePath("sbtc-usdcx")) ?? "", /cannot be read/, "an unreadable other-pair file holds (fail closed)");
  } finally {
    delete process.env.DLMM_PENDING_STATE_PATH;
    delete process.env.DLMM_OBSERVE_PAIR;
    delete process.env.DLMM_EXTRA_PAIRS;
  }
});
