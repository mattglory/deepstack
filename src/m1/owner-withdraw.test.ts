import { test } from "node:test";
import assert from "node:assert/strict";
import { consumeHolds, parseAmount, tokenWithdrawalFlow } from "./owner-withdraw.js";
import { withdrawnStx, withdrawnUsd, type CapitalFlow } from "./metrics.js";
import { drawdownInputs } from "./risk-state.js";

const U = "SP120SBRBQJ00MCWS7TM5R8WJNTTKD5K0HFRC2CNE.usdcx::usdcx-token";
const S = "SM3VDXK3WZZSA84XXFKAFAF15NNZX32CTSG82JFQ4.sbtc-token::sbtc-token";

test("parseAmount: decimals enforced, malformed refused", () => {
  assert.equal(parseAmount("900", 6), 900_000_000n);
  assert.equal(parseAmount("1198.058187", 6), 1_198_058_187n);
  assert.equal(parseAmount("1.0000001", 6), null);
  assert.equal(parseAmount("-5", 6), null);
  assert.equal(parseAmount("1e3", 6), null);
});

test("consumeHolds: takes from the asset's holds oldest first; refuses more than is held", () => {
  const holds = [
    { id: "s", t: "2026-11-27T22:37:06Z", asset: S, amount: "1975890" },
    { id: "u", t: "2026-11-27T22:37:40Z", asset: U, amount: "1198058187" },
  ];
  assert.deepEqual(consumeHolds(holds, U, 900_000_000n), [holds[0], { ...holds[1], amount: "298058187" }]);
  assert.deepEqual(consumeHolds(holds, U, 1_198_058_187n), [holds[0]]); // emptied hold removed
  assert.equal(consumeHolds(holds, U, 1_198_058_188n), null);
  assert.equal(consumeHolds(holds, U, 0n), null);
  const two = [{ id: "a", t: "2026-01-01T00:00:00Z", asset: U, amount: "100" }, { id: "b", t: "2026-01-02T00:00:00Z", asset: U, amount: "100" }];
  assert.deepEqual(consumeHolds(two, U, 150n), [{ ...two[1], amount: "50" }]);
});

test("tokenWithdrawalFlow: negative, USD fixed, STX equivalent at that time", () => {
  const f = tokenWithdrawalFlow("2026-12-01T12:00:00Z", "0xabc", "usdcx", 900_000_000n, 6, 1, 0.25);
  assert.deepEqual(f, { t: "2026-12-01T12:00:00Z", txid: "0xabc", stx: -3600, asset: "usdcx", amount: "-900000000", usd: -900, note: "owner withdrawal" });
});

test("tokenWithdrawalFlow: sBTC (8 decimals) valued at the BTC price, and counted as a fixed-USD flow", () => {
  const f = tokenWithdrawalFlow("2026-12-01T12:00:00Z", "0xdef", "sbtc", 1_975_890n, 8, 60_000, 0.25);
  assert.ok(Math.abs(f.usd - -1185.534) < 1e-9);
  assert.ok(Math.abs(f.stx - -4742.136) < 1e-6);
  assert.equal(f.amount, "-1975890");
  assert.ok(Math.abs(withdrawnUsd([f], null, null) - 1185.534) < 1e-9);
  assert.equal(withdrawnStx([f], null, null, { stxOnly: true }), 0);
});

test("drawdown: a USDCx withdrawal counts at its fixed USD value, not revalued with STX", () => {
  const flows: CapitalFlow[] = [
    { t: "2026-11-20T00:00:00Z", txid: "s", stx: -100, note: "owner withdrawal" },
    tokenWithdrawalFlow("2026-12-01T12:00:00Z", "u", "usdcx", 900_000_000n, 6, 1, 0.25),
  ];
  const since = "2026-11-17T00:00:00Z";
  assert.equal(withdrawnStx(flows, since, null), 3700);
  assert.equal(withdrawnStx(flows, since, null, { stxOnly: true }), 100);
  assert.equal(withdrawnUsd(flows, since, null), 900);
  // STX doubles after the withdrawal: the USDCx leg stays $900.
  const d = drawdownInputs({ portfolioY: 15000, portfolioUsd: 4000 }, 10000, 3700, 0.5, { stxOnlyY: 100, usd: 900 });
  assert.equal(d.now, (10000 + 100) * 0.5 + 900);
  // without `fixed` it behaves as before
  assert.equal(drawdownInputs({ portfolioY: 15000, portfolioUsd: 4000 }, 10000, 3700, 0.5).now, 13700 * 0.5);
});
