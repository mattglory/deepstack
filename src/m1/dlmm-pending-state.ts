// The pending re-add of a recenter whose rebalance didn't finish (see nextReaddStep in
// dlmm-recenter.ts). Persisted so a restart, or the next cycle, resumes it instead of re-adding
// from whatever the wallet holds. Same pattern as dlmm-failstreak-state.ts.
//
// Config: DLMM_PENDING_STATE_PATH, default journal/dlmm-pending-readd.json (journal/ survives
// deploys). Deleting the file abandons the pending re-add; the tokens stay in the wallet.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { extraDlmmPairs, pairScopedPath, primaryDlmmPair } from "./dlmm-pairs.js";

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

// Every pending file that can hold loose tokens in the shared wallet: the primary pair's and
// each extra pair's (dlmm-pairs.ts). Throws when the pair configuration is invalid
// (extraDlmmPairs), which callers must treat as "unknown" and hold (fail closed).
export function allPendingStatePaths(): string[] {
  return [primaryDlmmPair(), ...extraDlmmPairs()].map((pair) => pendingStatePath(pair));
}

// While a DLMM re-add is pending, its withdrawn tokens sit loose in the same wallet as the XYK
// side's inventory, and nothing marks them as reserved. The XYK step must not trade then: on
// 2026-11-14/15 a re-add stopped after three aborted rebalance swaps, and over the next ten hours
// the XYK step counted the loose sBTC as its own, added it to the XYK pool eight times and sold
// some for STX nine times, about 0.019 sBTC of the 0.041 the re-add was waiting for.
// Returns why the XYK step must hold this cycle, or null. A pending record is enough to hold. So is
// a file that exists but cannot be read: loadPending returns null for it, and treating that as
// "nothing pending" would let the XYK step trade the loose tokens again (fail closed).
// EVERY pair's file is checked, not just the primary's (R89-1): an extra pair's withdrawn tokens
// (stx-sbtc: STX and sBTC, exactly the XYK pool's two tokens) sit in the same wallet.
export function xykHoldReasonForPendingReadd(paths?: string[]): string | null {
  let list: string[];
  if (paths) {
    list = paths;
  } else {
    try {
      list = allPendingStatePaths();
    } catch (err) {
      return `cannot tell which DLMM pairs may have a pending re-add (${(err as Error).message}); the XYK step holds until the configuration is fixed`;
    }
  }
  for (const path of list) {
    const p = loadPending(path);
    if (!p) {
      if (existsSync(path))
        return `the pending DLMM re-add file ${path} exists but cannot be read; the XYK step holds until a human fixes or removes it`;
      continue;
    }
    return `a DLMM re-add is pending (${p.pair}, since ${p.t}); its withdrawn tokens are in the wallet, so the XYK step holds until it is finished or abandoned`;
  }
  return null;
}

// The same rule inside the DLMM step (R89-1): pair `ownPath`'s recenter or open must not start
// while ANOTHER pair's re-add is pending — the other pair's withdrawn tokens sit loose in the
// same balance this pair's open would size from and its rebalance swaps would spend. The pair's
// own pending file is the resume path's concern, not this check's. Unreadable file or invalid
// pair configuration: hold (fail closed), same as the XYK hold.
export function otherPairPendingHoldReason(ownPath: string): string | null {
  let list: string[];
  try {
    list = allPendingStatePaths();
  } catch (err) {
    return `cannot tell which DLMM pairs may have a pending re-add (${(err as Error).message}); holding rather than risk spending another pair's tokens`;
  }
  for (const path of list) {
    if (path === ownPath) continue;
    const p = loadPending(path);
    if (!p) {
      if (existsSync(path))
        return `another pair's pending re-add file ${path} exists but cannot be read; holding until a human fixes or removes it`;
      continue;
    }
    return `the ${p.pair} pair's re-add is pending (since ${p.t}); its withdrawn tokens share this wallet, so this pair holds rather than spend them`;
  }
  return null;
}
