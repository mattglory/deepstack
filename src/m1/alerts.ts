// Safety-event alerts (assessment 2026-11, DSA-06 / roadmap D1).
//
// The dead-man's switch (journal.ts pingHealthcheck) used to say only "ok" or "fail", and several
// safety events said nothing at all: a KILL left on for days, a drawdown halt, an XYK transaction
// that aborted, the lifetime trade cap being reached, the fee reserve running low, a full disk, or
// a journal that can no longer be written. Each cycle now collects its safety events here, and the
// one ping at the end of the cycle carries them as a short plain-text body, which healthchecks.io
// shows in the check's event log and in the alert it sends.
//
// Two severities:
// - "fail": needs a human. The cycle's ping is /fail, so healthchecks.io alerts (it notifies on the
//   check going down, not on every ping, so a condition that persists is one alert, not one per cycle).
// - "info": worth seeing, not worth waking anyone. The ping stays "ok" and carries the line.
//
// Pure apart from freeBytes() (statfs); unit-tested in alerts.test.ts.

import { statfsSync } from "node:fs";
import { dirname, resolve } from "node:path";

export type Severity = "fail" | "info";
export interface SafetyEvent { kind: string; severity: Severity; detail: string }

/** healthchecks.io keeps up to 100 kB of a ping body; the alert email shows far less. Keep it short. */
export const ALERT_BODY_MAX = 4_000;

/** "fail" if any event needs a human, else "ok". */
export function pingStatus(events: SafetyEvent[]): "ok" | "fail" {
  return events.some((e) => e.severity === "fail") ? "fail" : "ok";
}

/**
 * Remove secrets from text that leaves the host: the value of every environment variable whose name
 * marks it as secret (keys, tokens, the healthcheck URL itself, RPC endpoints that may embed a key),
 * and the query string of any URL. Errors from third-party reads can quote a URL; an alert must
 * never carry a credential, and the healthcheck URL is itself a capability (DSA-29).
 */
export function redactSecrets(text: string, env: NodeJS.ProcessEnv = process.env): string {
  let out = text;
  const secretName = /KEY|TOKEN|SECRET|PASSWORD|MNEMONIC|PRIVATE|WEBHOOK|HEALTHCHECK_URL|STACKS_API/i;
  const values = Object.entries(env)
    .filter(([k, v]) => secretName.test(k) && typeof v === "string" && v.length >= 8)
    .flatMap(([k, v]) => v!.split(",").map((part) => [k, part.trim()] as const))
    // A URL-valued secret: its long path segments too (the healthcheck's UUID is the capability,
    // and an RPC key can sit in the path), so a partial quote of the URL can't carry it out.
    .flatMap(([k, v]) => [[k, v] as const, ...urlSegments(v).map((seg) => [k, seg] as const)])
    .filter(([, v]) => v.length >= 8)
    .sort((a, b) => b[1].length - a[1].length); // longest first, so a prefix can't leave a tail behind
  for (const [k, v] of values) out = out.split(v).join(`<${k}>`);
  // Userinfo and query strings of any remaining URL.
  return out.replace(/\b(https?:\/\/)(?:[^\s/@]+@)?([^\s?#]+)\?[^\s]*/g, "$1$2?…").replace(/\b(https?:\/\/)[^\s/@]+@/g, "$1");
}

function urlSegments(v: string): string[] {
  try {
    return new URL(v).pathname.split("/").filter((seg) => seg.length >= 16);
  } catch {
    return [];
  }
}

/** The ping body: a header line, then fail lines before info lines. Redacted and length-capped. */
export function formatAlertBody(events: SafetyEvent[], opts: { t: string; drill?: boolean }): string {
  const ordered = [...events.filter((e) => e.severity === "fail"), ...events.filter((e) => e.severity === "info")];
  const lines = [
    `${opts.drill ? "DRILL (not a real event): " : ""}deepstack agent ${opts.t}`,
    ...ordered.map((e) => `${e.severity === "fail" ? "FAIL" : "info"} ${e.kind}: ${e.detail}`),
  ];
  const body = redactSecrets(lines.join("\n"));
  return body.length <= ALERT_BODY_MAX ? body : `${body.slice(0, ALERT_BODY_MAX - 20)}\n…(truncated)`;
}

/**
 * KILL is deliberate, so on its own it is "info". Left on for `alertAfterHours` or more it is "fail":
 * trading has been stopped that long, and someone should either clear it or confirm it stays.
 */
export function killEvent(killedSinceMs: number | null, nowMs: number, alertAfterHours: number): SafetyEvent | null {
  if (killedSinceMs === null) return null;
  const hours = Math.max(0, (nowMs - killedSinceMs) / 3_600_000);
  return hours >= alertAfterHours
    ? { kind: "kill-long", severity: "fail", detail: `KILL engaged for ${hours.toFixed(1)} h (alert after ${alertAfterHours} h): no trading in that time. Clear it, or confirm it stays.` }
    : { kind: "kill", severity: "info", detail: `KILL engaged for ${hours.toFixed(1)} h (alerts after ${alertAfterHours} h)` };
}

/**
 * The safety gate's halt reasons (safety.ts assessSafety). KILL is reported by killEvent, an
 * unusable baseline is a risk-state problem, and an inconsistent wallet read is the
 * read-inconsistent event, so all three are skipped here. A drawdown halt needs a
 * human every time. The others (price divergence, no price reference, pool paused) clear on their
 * own and usually do within a cycle or two, so they alert only once they have lasted `persistCycles`.
 */
export function haltEvents(reasons: string[], streak: number, persistCycles: number): SafetyEvent[] {
  const out: SafetyEvent[] = [];
  for (const r of reasons) {
    if (/kill-switch/i.test(r) || /baseline unusable/i.test(r) || /wallet read inconsistent/i.test(r)) continue;
    if (/drawdown/i.test(r)) out.push({ kind: "drawdown-halt", severity: "fail", detail: r });
    else if (streak >= persistCycles) out.push({ kind: "safety-halt", severity: "fail", detail: `${r} (for ${streak} cycles)` });
    else out.push({ kind: "safety-halt", severity: "info", detail: `${r} (cycle ${streak} of ${persistCycles} before it alerts)` });
  }
  return out;
}

/** The XYK transaction of this cycle, if it failed to broadcast or did not succeed on chain. */
export function xykAbortEvent(tick: Record<string, unknown>): SafetyEvent | null {
  const action = String(tick.action ?? "trade");
  if (tick.broadcastError !== undefined) return { kind: "xyk-abort", severity: "fail", detail: `XYK ${action}: broadcast failed (${String(tick.broadcastError)})` };
  if (tick.status !== undefined && tick.status !== "success") return { kind: "xyk-abort", severity: "fail", detail: `XYK ${action}: ${String(tick.txid ?? "")} ended ${String(tick.status)}` };
  if (tick.refused !== undefined) return { kind: "xyk-refused", severity: "info", detail: `XYK trade refused before broadcast: ${String(tick.refused)}` };
  return null;
}

/**
 * The lifetime --max-trades cap. Reaching it is deliberate design, but the XYK leg then stops for
 * good until a human raises it, so the first cycle that finds it reached alerts once; later
 * cycles carry it as info.
 */
export function tradeCapEvent(live: boolean, trades: number, maxTrades: number, alreadyAlerted: boolean): SafetyEvent | null {
  if (!live || trades < maxTrades) return null;
  return { kind: "trade-cap", severity: alreadyAlerted ? "info" : "fail", detail: `--max-trades ${maxTrades} reached (${trades} trades): the XYK leg only observes until it is raised` };
}

/** Native STX below the fee reserve: the agent's own transactions will soon fail for fees. */
export function feeReserveEvent(nativeStxMicro: bigint, reserveMicro: bigint): SafetyEvent | null {
  if (nativeStxMicro >= reserveMicro) return null;
  return { kind: "fee-reserve-low", severity: "fail", detail: `native STX ${Number(nativeStxMicro) / 1e6} is below the ${Number(reserveMicro) / 1e6} STX fee reserve` };
}

/** Free space where the journal is written (its nearest existing directory); null if unreadable. */
export function freeBytes(dir: string): number | null {
  for (let d = resolve(dir); ; d = dirname(d)) {
    try {
      const s = statfsSync(d);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      if (dirname(d) === d) return null;
    }
  }
}

export function diskEvent(free: number | null, minFreeMb: number): SafetyEvent | null {
  if (free === null) return { kind: "disk-unknown", severity: "info", detail: "free disk space of the journal directory could not be read" };
  const mb = free / 1_048_576;
  return mb < minFreeMb ? { kind: "disk-low", severity: "fail", detail: `${mb.toFixed(0)} MB free where the journal is written (alert below ${minFreeMb} MB)` } : null;
}

/** Journal lines that could not be written since the last cycle (journal.ts takeJournalWriteFailures). */
export function journalEvent(f: { count: number; last: string }): SafetyEvent | null {
  if (f.count === 0) return null;
  return { kind: "journal-write-failed", severity: "fail", detail: `${f.count} journal line(s) not written (last: ${f.last}): the audit trail has a gap` };
}

/** A positive number from the environment, or the default. */
export function envPositive(name: string, dflt: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : dflt;
}

/**
 * One example of each alert the agent raises on its own (roadmap D1), for the attended drill
 * (alert-drill-cli.ts). alerts.test.ts checks that it covers every D1 kind.
 */
export const DRILL_EVENTS: SafetyEvent[] = [
  { kind: "drawdown-halt", severity: "fail", detail: "session drawdown 16.00% > 15.00% limit" },
  { kind: "safety-halt", severity: "fail", detail: "price divergence 6.10% > 5.00% band (possible manipulation) (for 4 cycles)" },
  { kind: "circuit-breaker", severity: "fail", detail: "5 failures in a row ≥ 5: no new trades until a cycle succeeds" },
  { kind: "kill-long", severity: "fail", detail: "KILL engaged for 24.0 h (alert after 24 h): no trading in that time. Clear it, or confirm it stays." },
  { kind: "xyk-abort", severity: "fail", detail: "XYK swap-y-for-x: 0x… ended abort_by_post_condition" },
  { kind: "trade-cap", severity: "fail", detail: "--max-trades 1000 reached (1000 trades): the XYK leg only observes until it is raised" },
  { kind: "fee-reserve-low", severity: "fail", detail: "native STX 42 is below the 50 STX fee reserve" },
  { kind: "disk-low", severity: "fail", detail: "350 MB free where the journal is written (alert below 500 MB)" },
  { kind: "journal-write-failed", severity: "fail", detail: "1 journal line(s) not written (last: ENOSPC): the audit trail has a gap" },
  { kind: "read-inconsistent", severity: "fail", detail: "balance fell with no transaction from this wallet (nonce unchanged at 7): sBTC 100000 → 99000" },
  { kind: "rpc-budget", severity: "fail", detail: "950 Stacks API requests in the last minute (95% of the 1000/min budget)" },
];
