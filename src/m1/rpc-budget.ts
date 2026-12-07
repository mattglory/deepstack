// RPC budget monitoring (roadmap D2). The agent's reads and broadcasts share one provider rate
// limit: Hiro allows 50 requests/min unauthenticated and 900/min with an API key, shared across
// every endpoint and across every process using the same key or IP (rpc.ts header). One cycle
// makes dozens of calls in a burst, so the binding constraint is the per-minute window during a
// cycle, not the daily total. Until now nothing measured that spend: the first sign of trouble
// was reads failing (429), which fail cycles closed and, at the extreme, trip the circuit breaker.
//
// The counted set is defined by the instrumented call points, not by host matching: hiroFetch
// (rpc.ts — every withRpc read and every broadcast), latestBlock (rpc.ts) and the nonce gate
// (nonce-safety.ts) together carry exactly the Stacks API traffic. Third-party fetches (price
// references, the Bitflow ticker, OpenRouter, the healthcheck ping) do not share the Hiro budget
// and are not counted. The counter is per process: another process on the same key (a manual CLI,
// the watcher) is invisible to it, so an observed HTTP 429 — which can come from combined spend —
// is always an alert, at any count.
//
// Pure decisions (budgetStatus) are unit-tested; the window counter takes an injectable clock.

export interface RpcUsage {
  /** Stacks API requests in the trailing window. */
  requests: number;
  /** HTTP 429 responses in the trailing window (from any endpoint). */
  rateLimited: number;
}

const WINDOW_MS = 60_000;

let requestTimes: number[] = [];
let rateLimitedTimes: number[] = [];

const prune = (times: number[], now: number) => times.filter((t) => now - t < WINDOW_MS);

/** Record one Stacks API request (called by the instrumented fetch points in rpc.ts / nonce-safety.ts). */
export function noteStacksApiRequest(now = Date.now()): void {
  requestTimes.push(now);
}

/** Record a response status; only 429 (provider rate limit) is tracked. */
export function noteStacksApiResponse(status: number, now = Date.now()): void {
  if (status === 429) rateLimitedTimes.push(now);
}

/** Requests and 429s in the trailing 60 s. */
export function rpcUsage(now = Date.now()): RpcUsage {
  requestTimes = prune(requestTimes, now);
  rateLimitedTimes = prune(rateLimitedTimes, now);
  return { requests: requestTimes.length, rateLimited: rateLimitedTimes.length };
}

/** Test hook: the window is module state and would otherwise leak between tests in one process. */
export function resetRpcUsage(): void {
  requestTimes = [];
  rateLimitedTimes = [];
}

/** The per-minute budget the alert compares against. Default matches Hiro's published limits. */
export function rpcBudgetPerMin(): number {
  const raw = process.env.RPC_BUDGET_PER_MIN;
  if (raw !== undefined && raw !== "") return Number(raw);
  return process.env.HIRO_API_KEY ? 900 : 50;
}

/** Alert when usage reaches this share of the budget. */
export function rpcBudgetAlertPct(): number {
  const raw = process.env.RPC_BUDGET_ALERT_PCT;
  if (raw !== undefined && raw !== "") return Number(raw);
  return 80;
}

/**
 * null when spend is comfortable; otherwise why to alert. Any 429 alerts at any count: the
 * counter is per process, so a 429 can mean ANOTHER process on the same key pushed the combined
 * spend over — the one signal this process cannot see coming.
 */
export function budgetStatus(usage: RpcUsage, budgetPerMin: number, alertPct: number): string | null {
  if (!Number.isFinite(budgetPerMin) || budgetPerMin <= 0) return `RPC budget misconfigured (RPC_BUDGET_PER_MIN=${budgetPerMin})`;
  if (usage.rateLimited > 0) {
    return `${usage.rateLimited} HTTP 429 in the last minute — the provider rate limit is being hit (this process: ${usage.requests} requests; other processes on the same key count too)`;
  }
  const threshold = (budgetPerMin * alertPct) / 100;
  if (usage.requests >= threshold) {
    return `${usage.requests} Stacks API requests in the last minute — at/over ${alertPct}% of the ${budgetPerMin}/min budget`;
  }
  return null;
}
