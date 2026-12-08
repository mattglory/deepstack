// Pilot metrics logger — the evidence trail for grant M1/M2.
//
// Each agent cycle appends a sample (heartbeat + mid + inventory) to
// dashboard/metrics.json. Because the file lives inside dashboard/, deploying the
// dashboard publishes it same-origin (/metrics.json) — no backend, no CORS, no keys.
// The dashboard derives from it: uptime (actual vs expected heartbeats), mid/quote
// history (sparkline), and IL-adjusted return (current portfolio vs HODL-the-baseline).
// On-chain transactions remain the independently verifiable source of truth; this file
// is supporting evidence for cadence/uptime and price context.

import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { execSync } from "node:child_process";
import { isPrimaryPair } from "./dlmm-pairs.js";

export const METRICS_PATH = process.env.METRICS_PATH ?? "dashboard/metrics.json";
// Owner deposits/withdrawals live in their own file, written only by capital-flow-cli, so the
// agent (the only writer of metrics.json) and a recording can never overwrite each other's
// whole-file write (review of #20, 2026-10-23). journal/ survives deploys. The agent copies the
// list into metrics.json on each sample so the dashboard keeps reading one file.
// Read lazily by owner-claims.ts (its tests set the env after import), so the default lives in one place.
export function capitalFlowsPath(): string {
  return process.env.CAPITAL_FLOWS_PATH ?? "journal/capital-flows.json";
}
export const CAPITAL_FLOWS_PATH = capitalFlowsPath();
// Agent wallet changes (key rotation), written only by rotate-key-cli. A recorded migration lets
// the history continue on the new address instead of starting a fresh file; an unrecorded wallet
// change still starts fresh, since that is a different agent.
export const WALLET_MIGRATIONS_PATH = process.env.WALLET_MIGRATIONS_PATH ?? "journal/wallet-migrations.json";

// Which commit produced these numbers — otherwise the only way to know is to ask the
// operator (found via external review, 2026-09: a status message cited a stale commit
// hash with nothing published to catch the drift). Computed once per process and cached.
//
// The pilot VPS runs from a plain rsync copy (deploy/install.sh excludes .git from the
// sync on purpose, so an update never has to re-clone), so `git rev-parse` from the
// process's own cwd fails there — install.sh stamps the source commit into
// .deployed-commit instead. Falls back to git for local/dev runs (e.g. straight from
// the cloned repo), where that file won't exist.
let deployedCommitCache: string | undefined | null = null;
function deployedCommit(): string | undefined {
  if (deployedCommitCache === null) {
    try {
      deployedCommitCache = readFileSync(".deployed-commit", "utf8").trim() || undefined;
    } catch {
      try {
        deployedCommitCache = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
          .toString()
          .trim();
      } catch {
        deployedCommitCache = undefined;
      }
    }
  }
  return deployedCommitCache;
}
// 2000 holds ~41 days at the pilot's 30-min cadence — the whole run fits with margin.
// Raise via env only alongside a finer --interval; the two must be decided together
// (finer sampling improves the realised-vol estimate that sizes the band and LVR).
const MAX_SAMPLES = Number(process.env.MAX_SAMPLES ?? 2000);

export interface MetricsSample {
  t: string; // ISO timestamp
  mid: number; // on-chain pool mid (y per x)
  ext: number | null; // external reference mid
  xBase: string; // free x inventory (base units, stringified bigint)
  yBase: string; // free y inventory
  lpValueY: number; // LP position value in y
  dlmmValueY?: number; // DLMM position value in y (optional — only present once DLMM is active)
  freeUsdcxValueY?: number; // free (non-DLMM-locked) USDCx value in y this tick
  stxUsd?: number; // USD per STX used to value the DLMM position's non-STX leg this tick
  dlmmActiveBin?: number; // DLMM pool's active bin this tick (absent when the read failed) — the vol source for range width
  dlmmBinStep?: number; // that pool's bin step in bps, so a bin series is never mixed across pools
  dlmmFeesUsdcx?: number; // fees the DLMM position has earned since its deposit, from chain data (dlmm-fees.ts)
  // Extra DLMM pairs (dlmm-pairs.ts), keyed by pair. The primary pair keeps the fields above.
  dlmmPairs?: Record<string, DlmmPairSample>;
  dlmmPendingX?: number; // a pending DLMM re-add's withdrawn x (human units), loose in the wallet until re-added
  dlmmPendingY?: number; // and its y (USDCx)
  portfolioY: number; // total portfolio value in y
  safe: boolean; // safety gate outcome this cycle
  // Pool reserves at sample time (human units, optional — added 2026-07-19). k = x·y
  // grows only from fees on an XYK pool, so this series measures the pool's realised
  // fee yield and IL — the inputs for regime-matched allocation (post-pilot design).
  poolX?: number;
  poolY?: number;
}

// An owner deposit into or withdrawal from the agent wallet: capital that changed hands with
// the outside world, not a trading result. `stx` is signed, in STX: negative = withdrawn.
// Added 2026-10-22 after two owner withdrawals (65 STX on 10-14, 700 STX on 10-22) showed up as
// losses on the dashboard's HODL comparison and as drawdown in the agent's own risk checks.
export interface DlmmPairSample {
  valueY: number; // position value in y (STX), included in portfolioY
  activeBin?: number; // absent when the read failed, like dlmmActiveBin
  binStep?: number;
  feesY?: number; // fees earned since the deposit, in the pair's own y-token units (dlmm-fees.ts)
  feesValueY?: number; // the same fees in y (STX)
  feesSince?: string;
}

/** Per-pair basis and fees of an extra DLMM pair; the primary pair keeps dlmmBasis/dlmmFees. */
export interface DlmmPairState {
  basis?: { xQty: number; yQty: number; t: string };
  basisSetAt?: string;
  fees?: { y: number; valueY?: number; since: string; t: string };
}

// allocated: the venue an owner deposit was given to by an attended command (m1:flow -- allocate).
// An unallocated deposit is an "owner" reservation claim: no venue trades it (owner-claims.ts).
// `stx` is signed (negative = withdrawal) and in STX, so every STX-unit consumer (dashboard HODL,
// STX drawdown) keeps working. A non-STX flow (e.g. a USDCx withdrawal) also carries its asset, its
// base-unit amount and its USD value at the time; `stx` is then its STX equivalent at that time, and
// the USD drawdown uses the fixed `usd` instead (withdrawnUsd), so an STX price move after the
// withdrawal can't distort it.
export interface CapitalFlow { t: string; txid: string; stx: number; note?: string; allocated?: string; asset?: string; amount?: string; usd?: number }
// The same capital moved from one agent address to another. The transfers are not capital flows:
// nothing entered or left the operation, it changed address.
export interface WalletMigration { t: string; from: string; to: string; txids: string[]; note?: string }

export interface MetricsFile {
  pair: string;
  wallet: string;
  startedAt: string;
  intervalSec: number; // expected cadence — lets the dashboard compute uptime honestly
  baseline: { t: string; xBase: string; yBase: string; mid: number; portfolioY: number };
  // Cost basis of the LP position, as the deposited LEG QUANTITIES (x in human units,
  // y in human units) plus when tracking started. The honest income figure is
  //   feesNetIL = current LP value − (xQty·mid + yQty)
  // i.e. LP vs simply HOLDING the deposited legs — the definition of fees net of
  // impermanent loss. A scalar STX basis would smuggle the x-leg's price moves into
  // "income". Maintained on every add/withdraw; auto-initialised for positions that
  // predate tracking (fresh XYK deposits are always 50/50 by value).
  lpBasis?: { xQty: number; yQty: number; t: string };
  lpBasisY?: number; // legacy scalar — migrated to lpBasis on the next sample
  // Same idea as lpBasis, for the DLMM position: deposited leg quantities (x in human
  // units, y/USDCx in human units) plus when tracking started. Recenters (withdraw +
  // immediate re-add of the SAME wallet-owned capital) do not move this — only a genuine
  // net capital add/withdraw to the DLMM position should. Auto-initialised 50/50 by value
  // on the first sample that has a positive dlmmValueY and no existing basis; a more
  // accurate basis (the position's real x/y split, not a 50/50 guess) can be seeded
  // manually when the true composition is known, e.g. via a historical on-chain read.
  dlmmBasis?: { xQty: number; yQty: number; t: string };
  // When setDlmmBasis last wrote dlmmBasis. Kept apart from dlmmBasis.t, which is the "since"
  // date and stays at the original open across a recenter (adjustBasisForRecenter).
  dlmmBasisSetAt?: string;
  // Official pilot window. When set, the dashboard scopes uptime, IL-adjusted return,
  // and the price chart to the window, and the P&L report defaults its --since to it.
  // Set once by `m2:pilot-start` on the pilot box; funding must be complete BEFORE this.
  pilotStartedAt?: string;
  // usdcxQty: free (non-DLMM-locked) USDCx held at anchor, in human units. Added after
  // the fact (2026-09-13) once IL-adjusted return was found comparing the FULL portfolio
  // (free + LP + DLMM + free-USDCx, since the readMarket() fixes) against a baseline that
  // only ever captured free xBase/yBase — an apples-to-a-third-of-an-orange comparison.
  // Without this field, hodlNow undercounts the true anchor-time baseline by whatever
  // free USDCx existed then.
  //
  // lpBasis/dlmmBasis (added 2026-09-22): a SNAPSHOT of the top-level lpBasis/dlmmBasis at
  // the moment the pilot started — deliberately separate from those top-level fields, which
  // are meant to evolve (adjustLpBasis on real add/withdraw events; dlmmBasis resets when a
  // position goes empty and is later reopened, see recordSample). "IL-adjusted return"/the
  // Performance chart need a genuinely FIXED, top-up-free baseline for the life of the pilot
  // (see dashboard's hodlNow doc comment) — pointing them at the mutable top-level fields
  // instead is exactly the bug found 2026-09-22: a DLMM position withdrawn and reopened hours
  // later (a real capital event, correctly resetting the top-level dlmmBasis for the DLMM
  // P&L card) silently moved the PILOT-WIDE comparison's basis too, retroactively changing
  // what "hold your original pilot-start basket" meant for the whole chart.
  pilotBaseline?: {
    t: string; xBase: string; yBase: string; mid: number; portfolioY: number; usdcxQty?: number;
    lpBasis?: { xQty: number; yQty: number };
    dlmmBasis?: { xQty: number; yQty: number };
  };
  samples: MetricsSample[];
  capitalFlows?: CapitalFlow[];
  walletMigrations?: WalletMigration[];
  // Latest on-chain fee figure for the current DLMM position (dlmm-fees.ts), with its deposit time.
  dlmmFees?: { usdcx: number; since: string; t: string };
  dlmmPairs?: Record<string, DlmmPairState>;
  // One sample per UTC day for days that have left the rolling `samples` window, so the
  // dashboard's capital history is never limited to the last MAX_SAMPLES cycles.
  dailyHistory?: MetricsSample[];
  updated: string;
  deployedCommit?: string; // short git hash running when `updated` was written
}

// A missing file is null (fresh box). A file that exists but cannot be read or parsed is NOT
// silently replaced any more (C7, DSA-13): it used to read as null, and the next recordSample
// overwrote the whole pilot history with a fresh file. It is now moved aside to
// metrics.json.corrupt-<ts> (kept for a human to recover) and logged, and THEN reads as null,
// so recording starts a fresh file and the agent keeps running. If it cannot be moved aside,
// load() throws: writers (all wrapped in try/catch, or a CLI) then skip the write rather than
// overwrite it, and readers go through loadOrNull().
function load(): MetricsFile | null {
  let raw: string;
  try {
    raw = readFileSync(METRICS_PATH, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    return quarantine((e as Error).message);
  }
  try {
    const m = JSON.parse(raw);
    if (m && typeof m === "object" && Array.isArray(m.samples)) return m as MetricsFile;
    return quarantine("not a metrics object");
  } catch (e) {
    return quarantine((e as Error).message);
  }
}

function quarantine(why: string): null {
  const aside = `${METRICS_PATH}.corrupt-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  try {
    renameSync(METRICS_PATH, aside);
  } catch (e) {
    throw new Error(`${METRICS_PATH} unreadable (${why}) and could not be moved aside (${(e as Error).message}); refusing to overwrite it`);
  }
  console.error(`⛔ METRICS FILE UNREADABLE (${why}) — moved aside to ${aside}; starting a fresh ${METRICS_PATH}`);
  return null;
}

// Readers must never take the agent down over metrics (same policy as before).
function loadOrNull(): MetricsFile | null {
  try {
    return load();
  } catch (e) {
    console.error(`⛔ ${(e as Error).message}`);
    return null;
  }
}

// Atomic (temp file + rename), like addCapitalFlow: a crash or full disk mid-write leaves the
// previous file, never a half-written one that the next load() would have to quarantine.
function writeMetrics(m: MetricsFile): void {
  mkdirSync(dirname(METRICS_PATH), { recursive: true });
  const tmp = `${METRICS_PATH}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(m));
  renameSync(tmp, METRICS_PATH);
}

/**
 * The recorded mid/LP history, for deriving realised volatility and LVR. Empty when no
 * file exists yet — callers must treat "not enough history" as a normal state, not an
 * error, or the agent can't run on a fresh box.
 */
export function loadHistory(): MetricsSample[] {
  return loadOrNull()?.samples ?? [];
}

/**
 * The current (mutable, evolves on real capital events) LP/DLMM cost bases — the deposited
 * leg quantities each venue's organic-APR figure is measured against. Used by anything that
 * needs the SAME basis the dashboard's own LP/DLMM P&L cards use (e.g. the capital
 * allocator), rather than re-deriving or guessing it — see pnl-math.js's organicApr() for
 * the formula these bases feed.
 */
export function loadVenueBases(pair?: string | null): { lpBasis?: MetricsFile["lpBasis"]; dlmmBasis?: MetricsFile["dlmmBasis"] } {
  const m = loadOrNull();
  // An extra DLMM pair's basis lives under dlmmPairs (dlmm-pairs.ts); the primary's is dlmmBasis.
  const dlmmBasis = isPrimaryPair(pair) ? m?.dlmmBasis : m?.dlmmPairs?.[pair as string]?.basis;
  return { lpBasis: m?.lpBasis, dlmmBasis };
}

/**
 * Current drawdown of the portfolio (in y) from its high-water mark over the recorded
 * history, as a fraction in [0,1). 0 when at/above the peak or with no history. This is
 * the risk-off signal for defensive allocation — "how far below your best are you now".
 */
//
// Withdrawals are added back before comparing (see withdrawnStx), so taking money out is never
// read as a drawdown: a 700 STX withdrawal is not a trading loss, and must not push the agent
// into its defensive regime.
export function currentDrawdown(portfolioYNow: number, nowT = new Date().toISOString()): number {
  const hist = loadOrNull()?.samples ?? [];
  if (hist.length === 0 || !(portfolioYNow > 0)) return 0;
  const flows = loadCapitalFlows();
  const now = portfolioYNow + withdrawnStx(flows, null, nowT);
  const peak = Math.max(now, ...hist.map((s) => s.portfolioY + withdrawnStx(flows, null, s.t)));
  return peak > 0 ? Math.max(0, (peak - now) / peak) : 0;
}

/** Net STX withdrawn (withdrawals minus deposits) in the window (afterT, upToT]. null = open end. */
export function withdrawnStx(flows: CapitalFlow[], afterT: string | null, upToT: string | null, opts: { stxOnly?: boolean } = {}): number {
  const a = afterT === null ? -Infinity : Date.parse(afterT);
  const b = upToT === null ? Infinity : Date.parse(upToT);
  return flows.reduce((sum, f) => {
    const t = Date.parse(f.t);
    if (opts.stxOnly && isFixedUsdFlow(f)) return sum;
    return t > a && t <= b ? sum - f.stx : sum;
  }, 0);
}

/** A non-STX flow valued in USD when it happened (see CapitalFlow). */
export function isFixedUsdFlow(f: CapitalFlow): boolean {
  return !!f.asset && f.asset !== "stx" && typeof f.usd === "number" && Number.isFinite(f.usd);
}

/** Net USD withdrawn by non-STX flows in (afterT, upToT]: positive for withdrawals. */
export function withdrawnUsd(flows: CapitalFlow[], afterT: string | null, upToT: string | null): number {
  const a = afterT === null ? -Infinity : Date.parse(afterT);
  const b = upToT === null ? Infinity : Date.parse(upToT);
  return flows.reduce((sum, f) => {
    const t = Date.parse(f.t);
    return isFixedUsdFlow(f) && t > a && t <= b ? sum - f.usd! : sum;
  }, 0);
}

function readFlowsFile(): CapitalFlow[] {
  try {
    if (!existsSync(CAPITAL_FLOWS_PATH)) return [];
    const v = JSON.parse(readFileSync(CAPITAL_FLOWS_PATH, "utf8"));
    return Array.isArray(v) ? (v as CapitalFlow[]) : [];
  } catch {
    return [];
  }
}

/** The flows file, plus any flows recorded inside metrics.json before the file existed. */
export function loadCapitalFlows(): CapitalFlow[] {
  const byTx = new Map<string, CapitalFlow>();
  for (const f of [...(loadOrNull()?.capitalFlows ?? []), ...readFlowsFile()]) byTx.set(f.txid, f);
  return [...byTx.values()].sort((x, y) => Date.parse(x.t) - Date.parse(y.t));
}

/** Marks a recorded deposit as allocated to a venue (attended). Writes the flows file atomically. */
export function allocateCapitalFlow(txid: string, venue: string): "allocated" | "not-found" | "not-a-deposit" {
  const flows = loadCapitalFlows();
  const f = flows.find((x) => x.txid === txid);
  if (!f) return "not-found";
  if (!(f.stx > 0)) return "not-a-deposit";
  f.allocated = venue;
  mkdirSync(dirname(CAPITAL_FLOWS_PATH), { recursive: true });
  const tmp = `${CAPITAL_FLOWS_PATH}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(flows, null, 2));
  renameSync(tmp, CAPITAL_FLOWS_PATH);
  return "allocated";
}

/** Records a flow once (deduplicated by txid), keeping the list in time order. */
// Writes only the flows file, atomically (temp file + rename), so a reader never sees half a
// file. Never touches metrics.json.
export function addCapitalFlow(f: CapitalFlow): "added" | "exists" {
  const flows = loadCapitalFlows();
  if (flows.some((x) => x.txid === f.txid)) return "exists";
  flows.push(f);
  flows.sort((x, y) => Date.parse(x.t) - Date.parse(y.t));
  mkdirSync(dirname(CAPITAL_FLOWS_PATH), { recursive: true });
  const tmp = `${CAPITAL_FLOWS_PATH}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(flows, null, 2));
  renameSync(tmp, CAPITAL_FLOWS_PATH);
  return "added";
}

export function loadWalletMigrations(): WalletMigration[] {
  try {
    if (!existsSync(WALLET_MIGRATIONS_PATH)) return [];
    const v = JSON.parse(readFileSync(WALLET_MIGRATIONS_PATH, "utf8"));
    return Array.isArray(v) ? (v as WalletMigration[]) : [];
  } catch {
    return [];
  }
}

/** Records a migration once (deduplicated by from/to), atomically. Never touches metrics.json. */
export function addWalletMigration(mg: WalletMigration): "added" | "exists" {
  const list = loadWalletMigrations();
  if (list.some((x) => x.from === mg.from && x.to === mg.to)) return "exists";
  list.push(mg);
  list.sort((x, y) => Date.parse(x.t) - Date.parse(y.t));
  mkdirSync(dirname(WALLET_MIGRATIONS_PATH), { recursive: true });
  const tmp = `${WALLET_MIGRATIONS_PATH}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(list, null, 2));
  renameSync(tmp, WALLET_MIGRATIONS_PATH);
  return "added";
}

/** True when a recorded migration moved the agent from `from` to `to`. */
export function isRecordedMigration(migrations: WalletMigration[], from: string, to: string): boolean {
  return migrations.some((x) => x.from === from && x.to === to);
}

/**
 * Keep the day's last sample for each UTC day in `dropped`, merged into `daily` (one entry per
 * day, sorted). Pure. Used when samples leave the rolling window, so long-run history survives.
 */
export function mergeDaily(daily: MetricsSample[], dropped: MetricsSample[]): MetricsSample[] {
  const byDay = new Map(daily.map((s) => [s.t.slice(0, 10), s] as const));
  for (const s of dropped) {
    const day = s.t.slice(0, 10);
    const prev = byDay.get(day);
    if (!prev || Date.parse(s.t) >= Date.parse(prev.t)) byDay.set(day, s);
  }
  return [...byDay.keys()].sort().map((d) => byDay.get(d)!);
}

export function recordSample(
  pair: string,
  wallet: string,
  intervalSec: number,
  s: MetricsSample,
  extra: { dlmmFeesSince?: string } = {},
): void {
  try {
    let m = load();
    const migrations = loadWalletMigrations();
    // Same capital on a new key: keep the history and carry on under the new address.
    if (m && m.pair === pair && m.wallet !== wallet && isRecordedMigration(migrations, m.wallet, wallet)) {
      m.wallet = wallet;
    }
    // Start a fresh file when absent or the pair/wallet changed (new pilot context).
    if (!m || m.pair !== pair || m.wallet !== wallet) {
      m = {
        pair,
        wallet,
        startedAt: s.t,
        intervalSec,
        baseline: { t: s.t, xBase: s.xBase, yBase: s.yBase, mid: s.mid, portfolioY: s.portfolioY },
        samples: [],
        updated: s.t,
      };
    }
    m.intervalSec = intervalSec; // keep current cadence
    if (!m.lpBasis && s.mid > 0) {
      // Initialise (or migrate the legacy scalar): split 50/50 by value at current mid.
      const v = m.lpBasisY ?? (s.lpValueY > 0 ? s.lpValueY : 0);
      if (v > 0) m.lpBasis = { xQty: v / 2 / s.mid, yQty: v / 2, t: s.t };
      delete m.lpBasisY;
    }
    // Re-anchors on the FIRST sample ever, and again any time the position goes from empty
    // back to nonzero — a genuine withdraw-then-later-reopen is a new deposit, not a
    // continuation of the old one, and comparing it against a stale basis overstates IL by
    // whatever the price drifted across the whole gap (found 2026-09-22: a position reopened
    // ~2h earlier was being compared against its pilot-start basis from 25 days prior, showing
    // a fabricated -60.8% APR on what was actually a +2h-old, roughly breakeven position). A
    // same-cycle recenter (withdraw immediately followed by re-add) never shows an intervening
    // zero sample, so it correctly does NOT reset the basis — only a REAL gap does.
    const prevSample = m.samples.length ? m.samples[m.samples.length - 1] : null;
    const prevDlmmValueY = prevSample ? (prevSample.dlmmValueY ?? 0) : 0;
    // A basis set explicitly since the previous sample (the agent's recenter re-add, `open`, or
    // `set-basis`) is never overwritten here. Found 2026-11-06: a recenter whose withdraw and
    // re-add fell in different cycles left one zero sample, and this fallback then replaced the
    // agent's correct, adjusted basis with a 50/50 guess.
    // dlmmBasisSetAt, not dlmmBasis.t: a recenter keeps the original t, so t alone misses it.
    const setAt = m.dlmmBasisSetAt ?? m.dlmmBasis?.t;
    const basisSetSinceLastSample = !!m.dlmmBasis && !!prevSample && !!setAt && Date.parse(setAt) > Date.parse(prevSample.t);
    if ((!m.dlmmBasis || prevDlmmValueY <= 0) && !basisSetSinceLastSample && s.mid > 0 && (s.dlmmValueY ?? 0) > 0 && (s.stxUsd ?? 0) > 0) {
      // 50/50-by-value fallback when nothing better exists. dlmmValueY is in STX, but the DLMM
      // basis's y leg is USDCx (the pool is sBTC/USDCx), so the y half is converted at stxUsd.
      // Before 2026-11-06 it was stored in STX units, which showed a fabricated loss of about
      // two thirds of the position on the dashboard after the first such re-anchor.
      m.dlmmBasis = { xQty: s.dlmmValueY! / 2 / s.mid, yQty: (s.dlmmValueY! / 2) * s.stxUsd!, t: s.t };
    }
    m.samples.push(s);
    if (m.samples.length > MAX_SAMPLES) {
      m.dailyHistory = mergeDaily(m.dailyHistory ?? [], m.samples.slice(0, m.samples.length - MAX_SAMPLES));
      m.samples = m.samples.slice(-MAX_SAMPLES);
    }
    // Carry the owner-flow list (its own file) into metrics.json for the dashboard.
    const flows = loadCapitalFlows();
    if (flows.length) m.capitalFlows = flows;
    if (migrations.length) m.walletMigrations = migrations;
    if (s.dlmmFeesUsdcx != null && extra.dlmmFeesSince) m.dlmmFees = { usdcx: s.dlmmFeesUsdcx, since: extra.dlmmFeesSince, t: s.t };
    else if (!((s.dlmmValueY ?? 0) > 0)) delete m.dlmmFees; // no position: no fee figure
    // Extra pairs: the same fee rule per pair. Their basis is only ever set explicitly (the
    // recenter's open/re-add, or set-basis), never by the primary's 50/50 fallback above.
    for (const [pair, ps] of Object.entries(s.dlmmPairs ?? {})) {
      const st = ((m.dlmmPairs ??= {})[pair] ??= {});
      if (ps.feesY != null && ps.feesSince) st.fees = { y: ps.feesY, ...(ps.feesValueY != null ? { valueY: ps.feesValueY } : {}), since: ps.feesSince, t: s.t };
      else if (!(ps.valueY > 0)) delete st.fees;
    }
    m.updated = s.t;
    m.deployedCommit = deployedCommit();
    writeMetrics(m);
  } catch (err) {
    // Metrics are evidence, not safety-critical — never take the agent down over them.
    console.warn(`(metrics write skipped: ${(err as Error).message})`);
  }
}

/**
 * Anchor the official pilot window at the latest recorded sample. Idempotent by refusal:
 * a second call throws rather than silently moving the window (evidence windows are not
 * renegotiable mid-run — that is the whole point of having one).
 */
export function markPilotStart(): { startedAt: string; portfolioY: number } {
  const m = load();
  if (!m || m.samples.length === 0) throw new Error("no telemetry yet — run a cycle first");
  if (m.pilotStartedAt) throw new Error(`pilot already started at ${m.pilotStartedAt}`);
  const s = m.samples[m.samples.length - 1];
  m.pilotStartedAt = s.t;
  m.pilotBaseline = { t: s.t, xBase: s.xBase, yBase: s.yBase, mid: s.mid, portfolioY: s.portfolioY };
  // Re-anchor the LP basis to the position as it stands NOW, so LP P&L measures fees-net-IL
  // earned DURING the pilot — not dragged by the pre-pilot ramp. Same reason uptime/IL reset.
  if (s.lpValueY > 0 && s.mid > 0) m.lpBasis = { xQty: s.lpValueY / 2 / s.mid, yQty: s.lpValueY / 2, t: s.t };
  if (s.dlmmValueY && s.dlmmValueY > 0 && s.mid > 0 && !m.dlmmBasis) {
    m.dlmmBasis = { xQty: s.dlmmValueY / 2 / s.mid, yQty: s.dlmmValueY / 2, t: s.t };
  }
  // Fixed snapshot for hodlNow()/pnl.ts's "hold the original pilot-start basket" comparison —
  // see the pilotBaseline type's doc comment for why this must NOT be the same object as the
  // top-level lpBasis/dlmmBasis, which are meant to evolve with real capital events.
  if (m.lpBasis) m.pilotBaseline.lpBasis = { xQty: m.lpBasis.xQty, yQty: m.lpBasis.yQty };
  if (m.dlmmBasis) m.pilotBaseline.dlmmBasis = { xQty: m.dlmmBasis.xQty, yQty: m.dlmmBasis.yQty };
  writeMetrics(m);
  return { startedAt: s.t, portfolioY: s.portfolioY };
}

/**
 * Adjust the LP cost basis after an executed LP action.
 *   add:      both deposited leg quantities are appended (t is kept from first deposit)
 *   withdraw: both legs scale down by the withdrawn fraction (proportional burn)
 * Never throws — same policy as recordSample.
 */
export function adjustLpBasis(
  evt:
    | { kind: "add"; xQty: number; yQty: number; t: string }
    | { kind: "withdraw"; fraction: number },
): void {
  try {
    const m = load();
    if (!m) return;
    const b = m.lpBasis ?? { xQty: 0, yQty: 0, t: evt.kind === "add" ? evt.t : new Date().toISOString() };
    // Keep the recorded pair CONSISTENT: the cycle's sample was taken before the action,
    // the basis after it — comparing post-action basis against a pre-action LP value shows
    // every in-flight add as a fake loss (≈ the add's size) until the next cycle. So the
    // same event that moves the basis also moves the last sample's LP value estimate; the
    // next cycle's real reading replaces the estimate.
    const last = m.samples[m.samples.length - 1];
    if (evt.kind === "add") {
      m.lpBasis = { xQty: b.xQty + Math.max(0, evt.xQty), yQty: b.yQty + Math.max(0, evt.yQty), t: b.t };
      if (last) last.lpValueY += 2 * Math.max(0, evt.yQty); // equal-value legs by construction
    } else {
      const keep = 1 - Math.min(1, Math.max(0, evt.fraction));
      m.lpBasis = { xQty: b.xQty * keep, yQty: b.yQty * keep, t: b.t };
      if (last) last.lpValueY *= keep;
    }
    writeMetrics(m);
  } catch (err) {
    console.warn(`(lp basis update skipped: ${(err as Error).message})`);
  }
}

/**
 * Explicitly set (or clear) the DLMM cost basis right after a confirmed fresh open — called
 * by the code that just broadcast the transaction and knows the exact deposited legs, instead
 * of relying on recordSample()'s passive reset-on-reopen (which only fires if some cycle's
 * sample happens to observe the position at zero in between). A manual withdraw-then-reopen
 * done faster than one cycle interval never produces that zero sample, so the old basis
 * silently persists against a completely different position — found 2026-09-30: a $150 basis
 * left in place after a withdraw-then-$600-reopen, producing a fabricated +14,330% APR. This
 * does NOT apply to a routine same-capital recenter (withdraw + immediate re-add of the same
 * position, repositioned to new bins) — that correctly keeps the existing basis, since no new
 * capital entered; only a genuine fresh open (first-ever, or a deliberate resize) should reset it.
 */
export function setDlmmBasis(basis: { xQty: number; yQty: number; t: string } | null, pair?: string | null): void {
  try {
    const m = load();
    if (!m) return;
    if (!isPrimaryPair(pair)) {
      // An extra DLMM pair (dlmm-pairs.ts): its own basis, never the primary's dlmmBasis.
      const st = ((m.dlmmPairs ??= {})[pair as string] ??= {});
      if (basis) { st.basis = basis; st.basisSetAt = new Date().toISOString(); }
      else { delete st.basis; delete st.basisSetAt; }
    } else if (basis) { m.dlmmBasis = basis; m.dlmmBasisSetAt = new Date().toISOString(); }
    else { delete m.dlmmBasis; delete m.dlmmBasisSetAt; }
    writeMetrics(m);
  } catch (err) {
    console.warn(`(dlmm basis update skipped: ${(err as Error).message})`);
  }
}
