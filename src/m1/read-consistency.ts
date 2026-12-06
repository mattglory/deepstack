// Cycle-to-cycle wallet read check (vault v3 design note, section 11 item 3).
//
// A raw token balance in this wallet (STX, sBTC, the XYK LP token) can only fall through a
// transaction the wallet itself signed, and every such transaction raises the account nonce.
// So if a balance is lower than in the previous cycle's read while the nonce is unchanged, or the
// nonce is lower than before, the read is wrong (a stale or failed node read, a parsing or
// decimals fault), not the wallet. The agent then must not act on it: sizing a trade from a
// balance that is too low can withdraw liquidity or swap for no reason. The off-VPS wallet
// watcher already alerts a human on unexplained balance drops; this stops the agent itself
// before it trades on such a read.
//
// Rises with an unchanged nonce are fine: anyone can send tokens to the wallet (including
// lookalike dust). A fall after the nonce advanced is explained by a transaction of this account;
// whether that transaction was ours is the watcher's job, not this check's.
//
// Only raw base-unit balances are compared, never values, so price moves cannot trigger it.

export interface WalletRead {
  /** The account nonce at the read's block (number of transactions it has had confirmed). */
  nonce: bigint;
  /** Raw base-unit balances by a stable name, e.g. { stx, sbtc, lp }. */
  balances: Record<string, bigint>;
}

/** null when `cur` is consistent with `prev`; otherwise why the read must not be acted on. Pure. */
export function readInconsistency(prev: WalletRead | null, cur: WalletRead): string | null {
  if (!prev) return null;
  if (cur.nonce < prev.nonce) {
    return `account nonce went backwards (${prev.nonce} → ${cur.nonce}): the read is from older chain state`;
  }
  if (cur.nonce > prev.nonce) return null;
  const fell: string[] = [];
  for (const [asset, before] of Object.entries(prev.balances)) {
    const now = cur.balances[asset] ?? 0n;
    if (now < before) fell.push(`${asset} ${before} → ${now}`);
  }
  if (fell.length === 0) return null;
  return `balance fell with no transaction from this wallet (nonce unchanged at ${cur.nonce}): ${fell.join(", ")}`;
}
