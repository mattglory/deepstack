// Type declarations for pnl-math.js, a plain DOM-free ES module shared between the browser
// dashboard (imported directly as .js) and the backend allocator CLI (src/m1/allocator-cli.ts,
// outside tsconfig's "src"-only include, so TS can't infer this file's types on its own). A
// sibling .d.ts is how TS resolves types for a relatively-imported .js file regardless of
// project "include" scope. Kept in sync by hand with pnl-math.js's real exports; a drift
// would fail loudly in pnl-math.test.js at runtime either way.

export function hodlNow(m: unknown, s: { mid: number; stxUsd?: number; portfolioY: number }): number | null;

export function ilAdjustedReturn(m: unknown, s: { t: string; mid: number; stxUsd?: number; portfolioY: number }): number | null;

export function withdrawnUpTo(m: unknown, t: string): number;

export function adjustedPortfolio(m: unknown, s: { t: string; portfolioY: number }): number;

export function isPlausibleAgainstHodl(portfolioY: number, hodl: number | null, maxFrac?: number): boolean;

export function organicApr(args: {
  currentValueY: number;
  basisXQty: number;
  basisYQty: number;
  basisT: string;
  mid: number;
  yLegUsdRate?: number;
  minDays?: number;
}): { netY: number | null; apr: number | null; days: number };

export const AGENT_WALLETS: { current: string; past: { address: string; until: string }[] };

export function knownWallets(known?: typeof AGENT_WALLETS): { current: string; all: string[]; past: { address: string; until: string }[] };

export function pickTelemetry<M>(copies: (M | null | undefined)[], nowMs?: number, known?: typeof AGENT_WALLETS): { m: M | null; rejected: string[] };

export function heartbeatUptime(
  samples: { t: string }[],
  intervalSec: number,
  winStartIso: string,
): { pct: number; beats: number; expected: number; days: number } | null;

export function heartbeatDays(winStartIso: string, endIso: string, sources: ({ t?: string }[] | undefined | null)[]): { covered: number; total: number };

export function walletLegs(
  r: unknown,
  isAgent: (addr: string) => boolean,
  assets: Record<string, { sym: string; dp: number }>,
): { sent: Record<string, number>; received: Record<string, number> };
