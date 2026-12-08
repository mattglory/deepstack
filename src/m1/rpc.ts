// RPC failover — one provider must not be a single point of failure for a ≥95% uptime SLA.
//
// Every read the agent makes (Clarity read-onlys, balances, tx confirmation) previously
// resolved to a single hardcoded endpoint; a Hiro outage would have taken the whole pilot
// with it. withRpc() tries the primary (STACKS_API) then each STACKS_API_FALLBACKS entry
// in order, sticking with the last endpoint that worked so a dead primary costs one
// failure once, not one per call. No fallbacks configured = exactly the old behaviour.
//
// Fallbacks must speak the same Stacks/Hiro API surface (a QuickNode-style provider or a
// self-hosted stacks-blockchain-api). Mainnet only — testnet reads don't carry SLA risk.

import { AsyncLocalStorage } from "node:async_hooks";
import { broadcastTransaction, type StacksTransactionWire } from "@stacks/transactions";
import { config } from "../config.js";
import { noteStacksApiRequest, noteStacksApiResponse } from "./rpc-budget.js";

const strip = (s: string) => s.trim().replace(/\/+$/, "");

// Hiro's unauthenticated rate limit is 50 requests/min, SHARED across every endpoint,
// easy to exhaust with a single position read (dozens of calls) let alone concurrent
// activity from the live agent and manual CLI checks. An API key raises that to 900/min.
// Attach it only when the target is actually a Hiro host — the QuickNode fallback (or any
// other) neither needs nor recognizes it.
//
// Matched on the PARSED hostname (C8 / DSA-25): the old regex /(^|\.)hiro\.so\b/ also matched
// https://api.hiro.so.attacker.tld or a ".hiro.so" in a path/query, which would send the key to
// a non-Hiro host. https only, so the key never travels in clear text.
const isHiroHost = (baseUrl: string) => {
  try {
    const u = new URL(baseUrl);
    return u.protocol === "https:" && (u.hostname === "hiro.so" || u.hostname.endsWith(".hiro.so"));
  } catch {
    return false;
  }
};

/**
 * An endpoint as it may appear in logs and errors: scheme + host (+ port) only. Providers such
 * as QuickNode put the access token in the path or query, and these strings reach journald and
 * the journal's cycle-error records (C8 / DSA-25).
 */
export function redactEndpoint(baseUrl: string): string {
  try {
    const u = new URL(baseUrl);
    return u.pathname === "/" && !u.search ? u.origin : `${u.origin}/…`;
  } catch {
    return "<invalid endpoint>";
  }
}

/** Extra headers to send a Hiro endpoint — the API key if configured, empty otherwise. */
export function hiroHeaders(baseUrl: string): Record<string, string> {
  const key = process.env.HIRO_API_KEY;
  return key && isHiroHost(baseUrl) ? { "x-api-key": key } : {};
}

// The AbortSignal of the withRpc attempt currently running (C2 / DSA-08). hiroFetch attaches it,
// so a request still open when its attempt times out is aborted and its socket released, not
// left hanging in the background. AsyncLocalStorage carries it through the @stacks/transactions
// calls that invoke client.fetch, without changing every caller.
const attemptSignal = new AsyncLocalStorage<AbortSignal>();

/**
 * A fetch that attaches the Hiro API key when baseUrl is a Hiro host, and the current withRpc
 * attempt's abort signal. Pass as `client: { baseUrl, fetch: hiroFetch(baseUrl) }` to any
 * @stacks/transactions call that accepts a client — those functions call
 * `client.fetch(url, init)` internally.
 */
export function hiroFetch(baseUrl: string): typeof fetch {
  const extra = hiroHeaders(baseUrl);
  return ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const tip = chainTip.getStore();
    const url = tip && (typeof input === "string" || input instanceof URL) ? withTipParam(String(input), tip) : input;
    const attempt = attemptSignal.getStore();
    const signal = attempt && init?.signal ? AbortSignal.any([attempt, init.signal]) : (attempt ?? init?.signal);
    const withKey = Object.keys(extra).length === 0 ? init : { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), ...extra } };
    noteStacksApiRequest(); // rpc-budget.ts: every hiroFetch call is Stacks API traffic
    return fetch(url, signal ? { ...withKey, signal } : withKey).then((res) => {
      noteStacksApiResponse(res.status);
      return res;
    });
  }) as typeof fetch;
}

// Every endpoint must be https (C8 / DSA-25): reads over plain http can be altered in transit,
// and the agent sizes and prices trades from them. A misconfigured endpoint throws, so every
// read fails and nothing is broadcast, rather than silently trusting it.
// One chain tip per snapshot (review R105-1). On 2026-11-21 one cycle read the DLMM position and
// free USDCx from before the agent's own add and free sBTC from after it, because each read could
// land on a different node or indexer height, so the portfolio looked 29% down. Inside atChainTip(),
// every node read that hiroFetch makes (contract read-only calls, account and map reads) carries
// `tip=<index_block_hash>`, so they all describe the same block. A node that doesn't have that
// block yet answers with an error, so the read fails instead of mixing heights.
const chainTip = new AsyncLocalStorage<string>();
const PINNABLE = /\/v2\/(contracts\/call-read|accounts|map_entry|data_var)\//;

/** The index block hash the current reads are pinned to, if any (no 0x prefix). */
export function currentChainTip(): string | undefined {
  return chainTip.getStore();
}

/** `url` with `tip=` added when it is a node read that accepts one. Other URLs are unchanged. */
export function withTipParam(url: string, tip: string): string {
  if (!PINNABLE.test(url) || /[?&]tip=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}tip=${tip}`;
}

/** The latest block the indexer has: its index block hash (no 0x) and height. */
export async function latestBlock(): Promise<{ hash: string; height: number }> {
  return withRpc(async (baseUrl, signal) => {
    noteStacksApiRequest(); // raw fetch, not hiroFetch: count it for rpc-budget.ts too
    const r = await fetch(`${baseUrl}/extended/v2/blocks?limit=1`, { headers: hiroHeaders(baseUrl), signal });
    noteStacksApiResponse(r.status);
    if (!r.ok) throw new Error(`latest block: HTTP ${r.status}`);
    const b = ((await r.json()) as { results?: { index_block_hash?: string; height?: number }[] }).results?.[0];
    const hash = String(b?.index_block_hash ?? "").replace(/^0x/i, "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash) || !Number.isInteger(b?.height)) throw new Error("latest block: unexpected response");
    return { hash, height: b!.height as number };
  });
}

/**
 * True for the error a node gives when it doesn't have the pinned block yet. Hiro balances requests
 * across nodes, so the indexer's latest block can be missing on the node that answers one read.
 * Seen live 3 times in ~290 cycles after #111: "Chain tip not found" on a read-only call, and a bare
 * HTTP 404 on an account read (the account endpoint answers 200 for any address, so a 404 there is a
 * missing tip too). Any 404 inside a pinned snapshot counts: if it is something else, the one retry
 * fails the same way and the cycle fails as it did before.
 */
export function isTipMiss(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e);
  return /chain tip not found/i.test(m) || /\b404\b/.test(m);
}

/**
 * Run `attempt` and, if it fails with a tip miss, run it once more after `delayMs` (pure apart from
 * the wait; unit-tested). Any other error, or a second failure, is thrown as before.
 */
export async function retryOnTipMiss<T>(
  attempt: (n: number) => Promise<T>,
  opts: { retries?: number; delayMs?: number; onRetry?: (e: unknown) => void } = {},
): Promise<T> {
  const retries = opts.retries ?? 1;
  for (let n = 0; ; n++) {
    try {
      return await attempt(n);
    } catch (e) {
      if (n >= retries || !isTipMiss(e)) throw e;
      opts.onRetry?.(e);
      if ((opts.delayMs ?? 0) > 0) await new Promise((r) => setTimeout(r, opts.delayMs));
    }
  }
}

const TIP_RETRY_DELAY_MS = Number(process.env.TIP_RETRY_DELAY_MS ?? 3_000);

/**
 * Run `fn` with every node read pinned to one block, the latest the indexer has. If a node doesn't
 * have that block yet, the whole snapshot is read again once, pinned to a fresh tip (review on #111):
 * still one block for every read, never a mix. `fn` must not have side effects before its reads.
 */
export async function atChainTip<T>(fn: (tip: { hash: string; height: number }) => Promise<T>): Promise<T> {
  return retryOnTipMiss(
    async () => {
      const tip = await latestBlock();
      return chainTip.run(tip.hash, () => fn(tip));
    },
    { delayMs: TIP_RETRY_DELAY_MS, onRetry: (e) => console.log(`  [tip] node missing the pinned block (${(e instanceof Error ? e.message : String(e)).slice(0, 120)}); re-reading the snapshot at a fresh tip`) },
  );
}

export function endpoints(): string[] {
  const fallbacks = (process.env.STACKS_API_FALLBACKS ?? "")
    .split(",")
    .map(strip)
    .filter(Boolean);
  const eps = [strip(config.stacksApi), ...fallbacks];
  for (const e of eps) {
    let ok = false;
    try {
      ok = new URL(e).protocol === "https:";
    } catch {
      ok = false;
    }
    if (!ok) throw new Error(`refusing non-https Stacks API endpoint ${redactEndpoint(e)} (STACKS_API / STACKS_API_FALLBACKS)`);
  }
  return eps;
}

let preferred = 0; // index of the last endpoint that worked (may exceed the list if env changes)

// A hanging (not erroring) endpoint previously blocked withRpc forever — no fallback ever
// triggered because the loop was waiting on a promise that never settled. Race each attempt
// against a timeout so a stuck endpoint is treated as a failure like any other and the loop
// moves on to the next one.
const DEFAULT_RPC_TIMEOUT_MS = Number(process.env.RPC_TIMEOUT_MS ?? 15_000);

// On timeout the attempt's AbortController is aborted too (C2 / DSA-08): racing alone only
// stopped waiting, while the hung request kept its socket open.
function withTimeout<T>(p: Promise<T>, ms: number, label: string, ctl: AbortController): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${ms}ms`);
      ctl.abort(err);
      reject(err);
    }, ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Run a read against the first endpoint that answers. Throws only when ALL endpoints fail
 * (including timing out). `timeoutMs` bounds each individual endpoint attempt, not the whole
 * call — a full pass over N endpoints can take up to N * timeoutMs in the worst case.
 */
export async function withRpc<T>(fn: (baseUrl: string, signal: AbortSignal) => Promise<T>, timeoutMs = DEFAULT_RPC_TIMEOUT_MS): Promise<T> {
  const eps = endpoints();
  if (preferred >= eps.length) preferred = 0;
  let lastErr: unknown;
  for (let i = 0; i < eps.length; i++) {
    const idx = (preferred + i) % eps.length;
    try {
      const ctl = new AbortController();
      const out = await withTimeout(attemptSignal.run(ctl.signal, () => fn(eps[idx], ctl.signal)), timeoutMs, `RPC call to ${redactEndpoint(eps[idx])}`, ctl);
      if (idx !== preferred) {
        console.warn(`  [rpc] ${redactEndpoint(eps[preferred])} failing — switched to ${redactEndpoint(eps[idx])}`);
        preferred = idx;
      }
      return out;
    } catch (err) {
      // Library errors echo the full request URL ("Attempted to fetch <url>..."); strip the
      // endpoint's path/query from the message before it can reach a log or the journal.
      if (err instanceof Error && err.message.includes(eps[idx])) err.message = err.message.split(eps[idx]).join(redactEndpoint(eps[idx]));
      lastErr = err;
    }
  }
  throw lastErr;
}

export type BroadcastOutcome = { txid: string } | { error: string; reason?: string };

const strip0x = (h: string) => h.replace(/^0x/i, "").toLowerCase();

/**
 * Broadcast an already-SIGNED transaction through the configured endpoints (C2 / DSA-08), with
 * the same failover, per-attempt timeout and abort as withRpc. Live broadcasts used to go to the
 * SDK's default endpoint with no timeout.
 *
 * Idempotent by construction: every attempt sends the same signed bytes, so they share one txid
 * and at most one can ever be mined; nothing here re-signs or picks a new nonce. A transport
 * failure (throw, timeout, unparseable reply, or a node "ServerFailure*" rejection) moves on to
 * the next endpoint. Any other node rejection is final, except ConflictingNonceInMempool when the
 * endpoint already knows OUR txid (an earlier attempt landed): that is success.
 *
 * Never throws. A node rejection echoes the txid, so callers must test `"error" in r`, not the
 * presence of a txid.
 */
export async function broadcastSigned(tx: StacksTransactionWire, timeoutMs = DEFAULT_RPC_TIMEOUT_MS): Promise<BroadcastOutcome> {
  const ours = strip0x(tx.txid());
  try {
    return await withRpc(async (baseUrl) => {
      const client = { baseUrl, fetch: hiroFetch(baseUrl) };
      const res = (await broadcastTransaction({ transaction: tx, network: "mainnet", client })) as { txid?: string; error?: string; reason?: string };
      if (!("error" in res) && res.txid && strip0x(res.txid) === ours) return { txid: res.txid } as BroadcastOutcome;
      const reason = String(res.reason ?? "");
      if (reason.startsWith("ServerFailure")) throw new Error(`broadcast ${JSON.stringify(res)}`);
      if (reason === "ConflictingNonceInMempool") {
        const known = await client.fetch(`${baseUrl}/extended/v1/tx/0x${ours}`);
        if (known.ok) return { txid: `0x${ours}` };
      }
      return { error: JSON.stringify(res), reason } as BroadcastOutcome;
    }, timeoutMs);
  } catch (err) {
    return { error: `broadcast failed on every endpoint: ${(err as Error).message}` };
  }
}
