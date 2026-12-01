// Pure helpers for owner-withdraw-cli.ts (unit-tested).

import type { OwnerHold } from "./owner-claims.js";

/** A human amount ("900", "1198.058187") in base units; null if malformed or too many decimals. */
export function parseAmount(human: string, decimals: number): bigint | null {
  if (!/^[0-9]+([.][0-9]+)?$/.test(human)) return null;
  const [whole, frac = ""] = human.split(".");
  if (frac.length > decimals) return null;
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
}

/**
 * Take `amount` of `asset` out of the owner's holds, oldest first. A token withdrawal comes out of
 * what the owner set aside: if the holds on that asset don't cover it, it is refused (null), so a
 * withdrawal can never take tokens a venue is using. Holds that reach 0 are removed.
 */
export function consumeHolds(holds: OwnerHold[], asset: string, amount: bigint): OwnerHold[] | null {
  const held = holds.filter((h) => h.asset === asset).reduce((s, h) => s + BigInt(h.amount), 0n);
  if (amount <= 0n || amount > held) return null;
  let left = amount;
  const out: OwnerHold[] = [];
  for (const h of [...holds].sort((a, b) => Date.parse(a.t) - Date.parse(b.t))) {
    if (h.asset !== asset || left === 0n) { out.push(h); continue; }
    const have = BigInt(h.amount);
    const take = have < left ? have : left;
    left -= take;
    if (have - take > 0n) out.push({ ...h, amount: (have - take).toString() });
  }
  return out;
}

/** The capital-flow record of a confirmed token withdrawal (metrics.ts CapitalFlow). */
export function tokenWithdrawalFlow(
  t: string, txid: string, asset: string, amountBase: bigint, decimals: number, usdPerToken: number, usdPerStx: number,
): { t: string; txid: string; stx: number; asset: string; amount: string; usd: number; note: string } {
  const usd = (Number(amountBase) / 10 ** decimals) * usdPerToken;
  return { t, txid, stx: -usd / usdPerStx, asset, amount: (-amountBase).toString(), usd: -usd, note: "owner withdrawal" };
}
