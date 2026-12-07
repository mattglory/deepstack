// Dashboard P&L / IL-adjusted-return math — extracted from index.html's inline script so
// it's importable by a Node test without a DOM or a browser (external review, issue #7 —
// "the dashboard's P&L / IL-adjusted-return math ... untested"). Pure: no fetch, no DOM,
// only arithmetic on the metrics/sample objects passed in. index.html imports this file as
// an ES module — one source of truth, not a copy kept in sync by hand between the page and
// its tests.

// Value, in Y (STX) terms, of HOLDING the pilot's fixed-inception baseline basket, priced at
// the given sample's mid/stxUsd. Returns null when a required piece isn't available for THIS
// sample — a sample's own stxUsd (needed to value the USDCx-denominated legs) only exists
// from when that tracking started, so earlier samples correctly fall out of any series built
// from this rather than being charted against an incomplete, silently-wrong comparison.
export function hodlNow(m, s) {
  const b = m.pilotBaseline;
  if (!b || !(s.mid > 0)) return null;
  // FIXED snapshots taken once at pilot start (b.lpBasis/b.dlmmBasis) — NOT the top-level
  // m.lpBasis/m.dlmmBasis, which are meant to evolve with real capital events (an
  // add/withdraw, or a DLMM position going empty and later reopening). Using the mutable
  // ones here is exactly the 2026-09-22 bug: fixing the DLMM P&L card's basis (correctly, on
  // a real reopen) silently moved this pilot-wide "hold your original basket" comparison too.
  // Falls back to the mutable fields only for metrics files from before this snapshot existed.
  const lpBasis = b.lpBasis ?? m.lpBasis;
  const dlmmBasis = b.dlmmBasis ?? m.dlmmBasis;
  const usdcxQty = (b.usdcxQty ?? 0) + (dlmmBasis?.yQty ?? 0);
  if (usdcxQty > 0 && !(s.stxUsd > 0)) return null;
  let v = (Number(b.xBase) / 1e8) * s.mid + Number(b.yBase) / 1e6;
  if (lpBasis) v += lpBasis.xQty * s.mid + lpBasis.yQty;
  if (dlmmBasis) v += dlmmBasis.xQty * s.mid;
  if (usdcxQty > 0) v += usdcxQty / s.stxUsd;
  return v;
}

// IL-adjusted return: current portfolio vs hodlNow() at the same sample, as a percentage.
// null when hodlNow can't be computed yet, or is non-positive (division guard) — the caller
// (the headline card) renders null as "n/a", never as 0 or a fabricated number.
export function ilAdjustedReturn(m, s) {
  const hodl = hodlNow(m, s);
  return hodl !== null && hodl > 0 ? ((adjustedPortfolio(m, s) - hodl) / hodl) * 100 : null;
}

// Owner withdrawals (and deposits) recorded in m.capitalFlows, as net STX withdrawn up to and
// including time t. Same rule as src/m1/metrics.ts withdrawnStx(): flow.stx is signed, negative
// = withdrawn. Taking money out of the wallet is not a trading loss, so every comparison against
// the HODL baseline adds it back (added 2026-10-22, after two owner withdrawals showed as losses).
export function withdrawnUpTo(m, t) {
  const b = Date.parse(t);
  return (m.capitalFlows ?? []).reduce((sum, f) => (Date.parse(f.t) <= b ? sum - f.stx : sum), 0);
}

// The sample's portfolio with withdrawals made by then added back: the like-for-like figure to
// compare with holding the original basket.
export function adjustedPortfolio(m, s) {
  return s.portfolioY + withdrawnUpTo(m, s.t);
}

// The performance chart is a top-up-free track record (see renderPerformance in index.html).
// An STX withdrawal can be added back exactly, but an owner DEPOSIT that is then put to work in
// other tokens cannot: the comparison keeps treating it as STX held, so the curve ends up
// tracking the STX price instead of the agent. Found 2026-11-12: after the 27 Oct deposits
// (12,300 STX turned into sBTC/USDCx for the DLMM) the curve swung from +19% to -45% in step
// with STX/USD, while the per-venue P&L cards read about -27 STX in total. The track record
// therefore ends at the first deposit after `since`; per-venue P&L covers the time after it.
// Returns that deposit's time (ISO string), or null if there is none.
export function trackRecordEnd(m, since) {
  const from = Date.parse(since ?? 0) || 0;
  const deposits = (m.capitalFlows ?? []).filter((f) => f.stx > 0 && Date.parse(f.t) > from);
  if (!deposits.length) return null;
  return deposits.reduce((a, f) => (Date.parse(f.t) < Date.parse(a.t) ? f : a)).t;
}

// Where the capital sits, from one telemetry sample, in STX: free STX, free sBTC, the XYK LP
// position, the DLMM position and free USDCx. The allocation bar used to show only the free
// wallet balances, which ignore both positions (about 50 STX out of ~15,000 on 2026-11-12).
// A pending DLMM re-add (dlmmPendingX sBTC + dlmmPendingY USDCx, recorded from 2026-11-15) is
// shown as its own slice and taken out of the free balances it is sitting in, capped at them:
// those tokens belong to the DLMM, they are only between a withdraw and a re-add.
export function capitalAllocation(s) {
  const usdPerStx = s.stxUsd > 0 ? s.stxUsd : 0;
  let freeSbtc = s.mid > 0 ? (Number(s.xBase ?? 0) / 1e8) * s.mid : 0;
  let freeUsdcx = s.freeUsdcxValueY ?? 0;
  const pendX = s.mid > 0 ? Math.min(freeSbtc, (s.dlmmPendingX ?? 0) * s.mid) : 0;
  const pendY = usdPerStx > 0 ? Math.min(freeUsdcx, (s.dlmmPendingY ?? 0) / usdPerStx) : 0;
  freeSbtc -= pendX;
  freeUsdcx -= pendY;
  const parts = [
    { key: "stx", label: "Free STX", valueY: Number(s.yBase ?? 0) / 1e6 },
    { key: "sbtc", label: "Free sBTC", valueY: freeSbtc },
    { key: "xyk", label: "XYK position", valueY: s.lpValueY ?? 0 },
    { key: "dlmm", label: "DLMM position", valueY: s.dlmmValueY ?? 0 },
    { key: "dlmm-pending", label: "DLMM, re-add pending", valueY: pendX + pendY },
    // Extra DLMM pairs (src/m1/dlmm-pairs.ts), one slice each.
    ...Object.entries(s.dlmmPairs ?? {}).map(([pair, p]) => ({ key: "dlmm-extra", label: `DLMM ${pair}`, valueY: p?.valueY ?? 0 })),
    { key: "usdcx", label: "Free USDCx", valueY: freeUsdcx },
  ].filter((p) => p.valueY > 0);
  const total = parts.reduce((a, p) => a + p.valueY, 0);
  return { total, parts: parts.map((p) => ({ ...p, pct: total > 0 ? (p.valueY / total) * 100 : 0 })) };
}

// One point per UTC day for the "capital over time" chart: the day's last sample, from three
// sources merged by date, later sources winning: the static history.json (stitched from the
// gist's revision history, back to July 2026), the agent's own dailyHistory (days that have
// left the rolling sample window), and the live samples. Days without a USD price are dropped.
export function dailyCapitalSeries(historyDays = [], dailyHistory = [], samples = []) {
  const byDay = new Map();
  [historyDays, dailyHistory, samples].forEach((src, rank) => {
    for (const s of src ?? []) {
      if (!s?.t) continue;
      const day = s.t.slice(0, 10);
      const prev = byDay.get(day);
      if (!prev || rank > prev.rank || Date.parse(s.t) >= Date.parse(prev.s.t)) byDay.set(day, { s, rank });
    }
  });
  return [...byDay.keys()].sort().map((day) => byDay.get(day).s).filter((s) => s.stxUsd > 0).map((s) => {
    const a = capitalAllocation(s);
    const usd = Object.fromEntries(a.parts.map((p) => [p.key, (p.valueY * s.stxUsd)]));
    return { t: s.t, day: s.t.slice(0, 10), totalUsd: a.total * s.stxUsd, usd, dlmmRecorded: s.dlmmValueY !== undefined };
  });
}

// Glitch filter for the performance chart's series: a failed LP/DLMM-value read shows up as
// an implausible portfolio spike/drop relative to the HODL baseline, not as a missing sample
// — drop points where the two diverge by more than this fraction of the HODL value, well
// beyond realistic IL for this pilot's actual price/vol range. hodl must also be a valid,
// positive value (see hodlNow) or the point can't be compared at all.
export function isPlausibleAgainstHodl(portfolioY, hodl, maxFrac = 0.2) {
  return hodl !== null && hodl > 0 && Math.abs(portfolioY - hodl) < maxFrac * hodl;
}

// Per-venue organic (fees-only, IL-netted) P&L and annualised APR — a venue's current value
// vs. HOLDING its own deposited legs at today's price. Extracted from index.html's inline
// lpApr/dlmmApr calculations (previously two separate, hand-duplicated copies of this exact
// formula) so the dashboard and any other consumer (e.g. the capital allocator) share one
// implementation, not a second copy to silently drift out of sync -- see hodlNow's own
// comment above for the real incident this pattern has already caused once (2026-09-22).
//
// yLegUsdRate: omit for a venue whose y-leg is already native STX (e.g. XYK sBTC/STX); pass
// the STX/USD rate the venue's OWN value was computed with for a venue whose y-leg is a
// USD-pegged token (e.g. DLMM sBTC/USDCx) -- must be the same rate used to compute
// currentValueY in the first place, not a fresh client-side fetch, or net/APR silently
// stops meaning what it says.
//
// Returns { netY, apr, days } with apr === null before minDays of history exists (default 3
// -- annualising a shorter window is how LP marketing lies) or if hodlLegs isn't positive.
export function organicApr({ currentValueY, basisXQty, basisYQty, basisT, mid, yLegUsdRate, minDays = 3 }) {
  if (!(mid > 0) || !(currentValueY > 0) || basisXQty == null || basisYQty == null || !basisT) {
    return { netY: null, apr: null, days: 0 };
  }
  const yLegY = yLegUsdRate ? basisYQty / yLegUsdRate : basisYQty;
  if (yLegUsdRate != null && !(yLegUsdRate > 0)) return { netY: null, apr: null, days: 0 };
  const hodlLegs = basisXQty * mid + yLegY;
  const netY = currentValueY - hodlLegs;
  const days = (Date.now() - new Date(basisT).getTime()) / 864e5;
  const apr = hodlLegs > 0 && days >= minDays ? (netY / hodlLegs) * (365 / days) * 100 : null;
  return { netY, apr, days };
}

// The agent's addresses, fixed here rather than read from the telemetry (DSA-21): the page loads
// its numbers from a gist, and a gist naming another wallet must not be able to point the
// activity view, balances and explorer link at that wallet. A key rotation updates this list
// in a reviewed commit. `until` is the rotation time (telemetry walletMigrations, 4 txids).
export const AGENT_WALLETS = {
  current: "SP33TPST13VDWXV25YS08PDYJ383597BJJYHP4YV4",
  past: [{ address: "SP23PF43T06AH0BA2XD7XYKH16GECH242S238WK60", until: "2026-11-11T13:37:02Z" }],
};
export function knownWallets(known = AGENT_WALLETS) {
  return { current: known.current, all: [known.current, ...known.past.map((p) => p.address)], past: known.past };
}

// A telemetry timestamp more than this far in the future is not believed (clock skew allowance).
const MAX_FUTURE_MS = 10 * 60 * 1000;

// Choose the telemetry copy to render, from the same-origin file and the gist mirror (DSA-21).
// A copy is rejected, never rendered, when its `updated` or its last sample's time is missing or
// in the future (a future time would sort first and read as "live" forever), or when it names a
// wallet that isn't one of the agent's. Of the rest, the freshest wins. `rejected` says why each
// was dropped, for the page to show.
export function pickTelemetry(copies, nowMs = Date.now(), known = AGENT_WALLETS) {
  const wallets = knownWallets(known).all;
  const ok = [], rejected = [];
  for (const m of copies ?? []) {
    if (!m || typeof m !== "object") continue;
    const u = Date.parse(m.updated);
    const lastT = Date.parse(m.samples?.[m.samples.length - 1]?.t ?? m.updated);
    const why = !Number.isFinite(u) ? "no valid update time"
      : u > nowMs + MAX_FUTURE_MS || lastT > nowMs + MAX_FUTURE_MS ? `update time ${String(m.updated).slice(0, 40)} is in the future`
      : !wallets.includes(m.wallet) ? `it names an unknown wallet (${String(m.wallet).slice(0, 48)})`
      : null;
    if (why) rejected.push(why);
    else ok.push(m);
  }
  ok.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
  return { m: ok[0] ?? null, rejected };
}

// Heartbeat uptime over the span the retained samples actually cover. The telemetry keeps only
// the most recent beats (older ones are folded into one-per-day dailyHistory), so measuring the
// retained beats against the whole window since the pilot start read ~50% on 2026-11-20 when the
// agent had in fact been running throughout. samples must be oldest first.
export function heartbeatUptime(samples, intervalSec, winStartIso) {
  if (!(intervalSec > 0) || !samples?.length) return null;
  const from = Math.max(Date.parse(winStartIso), Date.parse(samples[0].t));
  const to = Date.parse(samples[samples.length - 1].t);
  if (!(to > from)) return null;
  const beats = samples.filter((s) => Date.parse(s.t) >= from && Date.parse(s.t) <= to).length;
  const expected = Math.max(1, Math.floor((to - from) / (intervalSec * 1000)) + 1);
  return { pct: Math.min(100, (beats / expected) * 100), beats, expected, days: (to - from) / 864e5 };
}

// Whole-window coverage: UTC days from winStart to end (inclusive) with at least one heartbeat on
// record in any source (history.json, dailyHistory, live samples). Catches a dead day anywhere in
// the full history, which the retained-beats uptime above can't see.
export function heartbeatDays(winStartIso, endIso, sources) {
  const start = winStartIso.slice(0, 10), end = endIso.slice(0, 10);
  const seen = new Set();
  for (const src of sources) {
    for (const s of src ?? []) {
      const d = s?.t?.slice(0, 10);
      if (d && d >= start && d <= end) seen.add(d);
    }
  }
  const total = Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1;
  return { covered: seen.size, total };
}

// What the agent sent and received in one transaction, per asset, in whole units. Used for DLMM
// router swaps ("-simple-multi"), which hop across several bins and sometimes pools, so a single
// sBTC/STX leg can't describe them. STX comes from stx_transfers (stx_sent also includes the fee).
export function walletLegs(r, isAgent, assets) {
  const sent = {}, received = {};
  const add = (book, sym, n) => { book[sym] = (book[sym] ?? 0) + n; };
  for (const x of r?.ft_transfers ?? []) {
    const a = assets[x.asset_identifier];
    if (!a) continue;
    if (isAgent(x.sender)) add(sent, a.sym, Number(x.amount) / 10 ** a.dp);
    if (isAgent(x.recipient)) add(received, a.sym, Number(x.amount) / 10 ** a.dp);
  }
  for (const x of r?.stx_transfers ?? []) {
    if (isAgent(x.sender)) add(sent, "STX", Number(x.amount) / 1e6);
    if (isAgent(x.recipient)) add(received, "STX", Number(x.amount) / 1e6);
  }
  return { sent, received };
}
