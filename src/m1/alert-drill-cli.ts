// Alert drill (roadmap D1: "each alert fired once in a drill"). Sends each safety alert the agent
// can raise to the configured healthcheck, once, clearly labelled DRILL, without causing the fault.
// Each alert is a /fail ping followed by an ok ping: healthchecks.io notifies when the check goes
// down and when it comes back, not on every ping, so each alert must be its own down/up pair.
// The point is to check the routing: every founder who should be paged receives each one.
//
//   npm run m1:alert-drill                     # preview: prints each body, sends nothing
//   npm run m1:alert-drill -- --send           # send all of them, 30 s apart
//   npm run m1:alert-drill -- --send --only=kill-long,disk-low --gap=10
//
// Safe to run while the agent runs: it only pings. The agent's own next ping (every cycle) sets the
// check to its real state again. The healthcheck URL is never printed.

import { loadDotenv } from "./wallet.js";
import { formatAlertBody, redactSecrets, DRILL_EVENTS } from "./alerts.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ping(url: string, status: "ok" | "fail", body: string): Promise<string | null> {
  try {
    const res = await fetch(status === "fail" ? `${url.replace(/\/$/, "")}/fail` : url, {
      method: "POST", body, headers: { "Content-Type": "text/plain; charset=utf-8" }, signal: AbortSignal.timeout(10_000),
    });
    return res.ok ? null : `HTTP ${res.status}`;
  } catch (e) {
    return redactSecrets((e as Error).message);
  }
}

async function main(): Promise<void> {
  loadDotenv();
  const argv = process.argv.slice(2);
  const send = argv.includes("--send");
  const only = argv.find((a) => a.startsWith("--only="))?.slice("--only=".length).split(",").filter(Boolean);
  const gapSec = Math.max(5, Number(argv.find((a) => a.startsWith("--gap="))?.slice("--gap=".length) ?? 30) || 30);
  const events = only ? DRILL_EVENTS.filter((e) => only.includes(e.kind)) : DRILL_EVENTS;
  if (only && events.length !== only.length) throw new Error(`unknown kind; choose from: ${DRILL_EVENTS.map((e) => e.kind).join(", ")}`);
  const url = process.env.HEALTHCHECK_URL;
  if (send && !url) throw new Error("HEALTHCHECK_URL is not set (.env): nothing to drill");

  console.log(`${events.length} drill alert(s)${send ? `, ${gapSec} s apart` : " (preview: add --send to send)"}\n`);
  let failed = 0;
  for (const [i, e] of events.entries()) {
    const body = formatAlertBody([e], { t: new Date().toISOString(), drill: true });
    console.log(`--- ${i + 1}/${events.length} ${e.kind}\n${body}`);
    if (!send) continue;
    const down = await ping(url!, "fail", body);
    await sleep(gapSec * 1000);
    const up = await ping(url!, "ok", formatAlertBody([{ kind: e.kind, severity: "info", detail: "drill alert cleared" }], { t: new Date().toISOString(), drill: true }));
    if (down || up) failed++;
    console.log(down || up ? `  ✗ ping failed: ${down ?? up}` : "  ✓ sent (down, then up)");
    if (i < events.length - 1) await sleep(gapSec * 1000);
  }
  if (!send) return;
  console.log(`\n${events.length - failed}/${events.length} sent. Each person on the check's alerts should now have ${events.length} "down" and ${events.length} "up" notifications, each body starting "DRILL". Record who received what.`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(redactSecrets((e as Error).message));
  process.exit(1);
});
