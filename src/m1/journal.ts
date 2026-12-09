// Decision journal — tick-by-tick audit trail (adopted from the Hummingbot
// Trading Agents Standard's journal/snapshot pattern, simplified).
//
// Every agent tick appends one JSON line: what was observed, what the safety
// gate said, what was decided and why, what the AI tuner set (when it ran),
// and what happened on-chain. Local evidence, gitignored — excerpts are
// published in the pilot results post; the chain remains the public record.
//
// Also here: the dead-man's-switch ping. If HEALTHCHECK_URL is set (e.g. a
// healthchecks.io check), the agent pings it every tick — if pings stop, you
// get alerted within minutes instead of discovering a dead agent days later.
// Protects the pilot's 95% uptime requirement.

import { appendFileSync, mkdirSync } from "node:fs";
import { redactSecrets, ALERT_BODY_MAX } from "./alerts.js";

const JOURNAL_DIR = process.env.JOURNAL_DIR ?? "journal";

// Writes that failed since the agent last asked (takeJournalWriteFailures). A failed write still
// never takes the agent down, but it is no longer only a console line: the next cycle's healthcheck
// ping reports it (alerts.ts journalEvent, roadmap D1).
let writeFailures = 0;
let lastWriteError = "";

export function appendJournal(entry: Record<string, unknown>): void {
  try {
    mkdirSync(JOURNAL_DIR, { recursive: true });
    const day = new Date().toISOString().slice(0, 10); // one file per day
    appendFileSync(`${JOURNAL_DIR}/${day}.jsonl`, JSON.stringify(entry) + "\n");
  } catch (err) {
    // Evidence, not safety-critical — never take the agent down over it. Counted for the alert.
    writeFailures++;
    lastWriteError = (err as Error).message;
    console.warn(`(journal write skipped: ${lastWriteError})`);
  }
}

/** Journal writes that failed since the last call, and the last error; resets the count. */
export function takeJournalWriteFailures(): { count: number; last: string } {
  const r = { count: writeFailures, last: lastWriteError };
  writeFailures = 0;
  return r;
}

/**
 * Dead-man's-switch ping.
 *
 * "ok" (default) reports a completed cycle. "fail" reports a cycle that threw — a live
 * process that cannot read the market is not healthy, and silence would only surface it
 * after the check's grace period. healthchecks.io treats a /fail ping as an immediate
 * alert, so a broken agent is loud rather than merely quiet.
 *
 * `body`, when given, is sent as the ping's plain-text body (POST): the cycle's safety events
 * (alerts.ts formatAlertBody), which healthchecks.io shows in the check's log and its alerts. It is
 * redacted again here, whatever the caller did, and never logged with the URL.
 */
export async function pingHealthcheck(status: "ok" | "fail" = "ok", body?: string): Promise<void> {
  const url = process.env.HEALTHCHECK_URL;
  if (!url) return; // graceful no-op until configured
  try {
    const target = status === "fail" ? `${url.replace(/\/$/, "")}/fail` : url;
    await fetch(
      target,
      body
        ? { method: "POST", body: redactSecrets(body).slice(0, ALERT_BODY_MAX), headers: { "Content-Type": "text/plain; charset=utf-8" }, signal: AbortSignal.timeout(10_000) }
        : { method: "GET", signal: AbortSignal.timeout(10_000) },
    );
  } catch {
    // Alerting outage must not affect trading; the missed ping IS the alert.
  }
}
