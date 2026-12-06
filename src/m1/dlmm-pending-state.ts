// The pending re-add of a recenter whose rebalance didn't finish (see nextReaddStep in
// dlmm-recenter.ts). Persisted so a restart, or the next cycle, resumes it instead of re-adding
// from whatever the wallet holds. Same pattern as dlmm-failstreak-state.ts.
//
// Config: DLMM_PENDING_STATE_PATH, default journal/dlmm-pending-readd.json (journal/ survives
// deploys). Deleting the file abandons the pending re-add; the tokens stay in the wallet.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pairScopedPath } from "./dlmm-pairs.js";

export interface PendingReadd {
  pair: string;
  xBase: bigint; // withdrawn X still to re-add (after swaps so far)
  yBase: bigint;
  before: { x: number; y: number }; // position legs before the withdraw, for the basis adjustment
  t: string; // when the withdraw confirmed
  abortedSwaps: number; // consecutive swaps that failed on-chain; stops retrying at the limit
  // A rebalance swap broadcast but not yet confirmed when the cycle moved on. Checked before the
  // next step, so a late confirmation is applied to the amounts rather than planned around
  // (review 2026-10-28, point 3).
  pendingSwap?: { txid: string; direction: "x-for-y" | "y-for-x" };
}

// An extra DLMM pair (dlmm-pairs.ts) keeps its own: journal/dlmm-pending-readd.<pair>.json.
export function pendingStatePath(pair?: string | null): string {
  return pairScopedPath(process.env.DLMM_PENDING_STATE_PATH ?? "journal/dlmm-pending-readd.json", pair);
}

export function loadPending(path = pendingStatePath()): PendingReadd | null {
  try {
    if (!existsSync(path)) return null;
    const j = JSON.parse(readFileSync(path, "utf8"));
    if (typeof j?.pair !== "string") return null;
    return {
      pair: j.pair, xBase: BigInt(j.xBase), yBase: BigInt(j.yBase),
      before: { x: Number(j.before?.x ?? 0), y: Number(j.before?.y ?? 0) },
      t: String(j.t), abortedSwaps: Number(j.abortedSwaps ?? 0),
      ...(j.pendingSwap?.txid ? { pendingSwap: { txid: String(j.pendingSwap.txid), direction: j.pendingSwap.direction === "y-for-x" ? "y-for-x" : "x-for-y" } } : {}),
    };
  } catch {
    return null;
  }
}

export function savePending(p: PendingReadd, path = pendingStatePath()): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify({ ...p, xBase: p.xBase.toString(), yBase: p.yBase.toString() }, null, 2));
  renameSync(tmp, path);
}

export function clearPending(path = pendingStatePath()): void {
  rmSync(path, { force: true });
}

// While a DLMM re-add is pending, its withdrawn tokens sit loose in the same wallet as the XYK
// side's inventory, and nothing marks them as reserved. The XYK step must not trade then: on
// 2026-11-14/15 a re-add stopped after three aborted rebalance swaps, and over the next ten hours
// the XYK step counted the loose sBTC as its own, added it to the XYK pool eight times and sold
// some for STX nine times, about 0.019 sBTC of the 0.041 the re-add was waiting for.
// Returns why the XYK step must hold this cycle, or null. A pending record is enough to hold. So is
// a file that exists but cannot be read: loadPending returns null for it, and treating that as
// "nothing pending" would let the XYK step trade the loose tokens again (fail closed).
export function xykHoldReasonForPendingReadd(path = pendingStatePath()): string | null {
  const p = loadPending(path);
  if (!p) {
    return existsSync(path)
      ? `the pending DLMM re-add file ${path} exists but cannot be read; the XYK step holds until a human fixes or removes it`
      : null;
  }
  return `a DLMM re-add is pending (${p.pair}, since ${p.t}); its withdrawn tokens are in the wallet, so the XYK step holds until it is finished or abandoned`;
}
