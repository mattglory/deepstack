// Owner withdrawal from the agent wallet, run on the server, so the agent's key never has to live
// in a browser wallet (review of #18, point 8, 2026-10-27). STX, or USDCx out of the owner's holds.
//
// Guards, all before anything is signed:
// - the destination must be on OWNER_WITHDRAW_ADDRESSES in .env (comma-separated), so a
//   look-alike address copied from wallet history (two address-poisoning attempts so far) can
//   never be paid;
// - the agent must be paused (KILL present), so the two never use the same nonce;
// - STX: the amount must leave at least STX_FEE_RESERVE (default 50 STX) for the agent's fees;
// - USDCx: the amount must be covered by the owner's USDCx holds (m1:flow -- holds), so it can
//   never take tokens a venue is using; the transfer carries a post-condition for exactly that
//   amount (deny mode), and the wallet must still have the STX fee;
// - the full destination is printed and its last 6 characters must be typed back.
// After it confirms, the withdrawal is recorded as a capital flow, so it isn't read as a loss
// (a USDCx or sBTC one at its USD value), and a token withdrawal is taken off the owner's holds.
//
//   npm run m1:withdraw -- <amount> --to=<address> [--asset=stx|usdcx|sbtc]                 # preview
//   npm run m1:withdraw -- <amount> --to=<address> [--asset=stx|usdcx|sbtc] --yes-mainnet   # send

import { createInterface } from "node:readline/promises";
import { makeSTXTokenTransfer, makeContractCall, broadcastTransaction, fetchNonce, Cl, Pc, PostConditionMode } from "@stacks/transactions";
import { getWallet, getStxBalance, ftBalance, apiBase } from "./wallet.js";
import { addCapitalFlow, loadCapitalFlows } from "./metrics.js";
import { publishMetrics, isPublishConfigured } from "./publish.js";
import { killFilePresent, killPath } from "./kill.js";
import { holdAssets, loadOwnerHolds, saveOwnerHolds } from "./owner-claims.js";
import { consumeHolds, parseAmount, tokenWithdrawalFlow } from "./owner-withdraw.js";
import { stxPriceUsd, btcPriceUsd } from "./dlmm-recenter-exec.js";

const FEE_USTX = 50_000n;
const argv = process.argv.slice(2);
const amountArg = argv.find((a) => !a.startsWith("--")) ?? "";
const to = argv.find((a) => a.startsWith("--to="))?.slice("--to=".length).trim() ?? "";
const assetKey = (argv.find((a) => a.startsWith("--asset="))?.slice("--asset=".length) ?? "stx").toLowerCase();
const yes = argv.includes("--yes-mainnet");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Polls every 6 s until the transfer confirms or fails. maxPolls = Infinity keeps checking until
// it does (the USDCx path: there is no later command to record a USDCx withdrawal, R120-1), with
// a reminder each minute; the operator can still Ctrl-C.
async function waitConfirmed(network: "mainnet" | "testnet", txid: string, maxPolls: number): Promise<{ status: string; t: string } | null> {
  for (let i = 1; i <= maxPolls; i++) {
    await sleep(6000);
    const j = await fetch(`${apiBase(network)}/extended/v1/tx/${txid}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { tx_status?: string; burn_block_time_iso?: string } | null;
    if (j?.tx_status && j.tx_status !== "pending") return { status: j.tx_status, t: j.burn_block_time_iso ?? new Date().toISOString() };
    if (i % 10 === 0) console.log(`  still pending after ${i / 10} min; still checking. Leave this running and do NOT run the command again.`);
  }
  return null;
}

async function main(): Promise<void> {
  const w = await getWallet(); // loads .env
  if (w.network !== "mainnet") throw new Error("this command is for the mainnet agent wallet");
  const allowed = (process.env.OWNER_WITHDRAW_ADDRESSES ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  if (allowed.length === 0) throw new Error("set OWNER_WITHDRAW_ADDRESSES in .env (your own addresses, comma-separated) first");
  if (!allowed.includes(to)) throw new Error(`refusing: ${to || "(no --to)"} is not on OWNER_WITHDRAW_ADDRESSES`);
  if (to === w.address) throw new Error("refusing: that is the agent wallet itself");
  if (assetKey !== "stx" && assetKey !== "usdcx" && assetKey !== "sbtc") throw new Error("usage: m1:withdraw -- <amount> --to=<address> [--asset=stx|usdcx|sbtc] [--yes-mainnet]");
  const a = holdAssets()[assetKey];
  const amount = parseAmount(amountArg, a.decimals);
  if (amount === null || amount <= 0n) throw new Error(`usage: m1:withdraw -- <amount> --to=<address> [--asset=stx|usdcx|sbtc] (at most ${a.decimals} decimals)`);
  const human = Number(amount) / 10 ** a.decimals;

  const reserve = BigInt(Math.round(Number(process.env.STX_FEE_RESERVE ?? 50) * 1e6));
  const stxBal = (await getStxBalance(w.address, w.network)).microStx;
  let newHolds: ReturnType<typeof consumeHolds> = null;
  if (assetKey === "stx") {
    if (amount + reserve + FEE_USTX > stxBal) {
      throw new Error(`refusing: leaves less than the ${Number(reserve) / 1e6} STX fee reserve (free STX ${Number(stxBal) / 1e6})`);
    }
    console.log(`withdraw ${human} STX\n  from  ${w.address} (agent)\n  to    ${to}\n  leaves ${(Number(stxBal - amount - FEE_USTX) / 1e6).toFixed(6)} STX loose`);
  } else {
    if (FEE_USTX > stxBal) throw new Error(`refusing: not enough STX for the fee (free STX ${Number(stxBal) / 1e6})`);
    const bal = await ftBalance(w.address, w.network, a.asset);
    if (amount > bal) throw new Error(`refusing: wallet holds ${Number(bal) / 10 ** a.decimals} ${assetKey}`);
    const h = loadOwnerHolds();
    if (!h.ok) throw new Error(`refusing: owner holds unreadable (${h.reason})`);
    newHolds = consumeHolds(h.value, a.asset, amount);
    const held = h.value.filter((x) => x.asset === a.asset).reduce((s, x) => s + BigInt(x.amount), 0n);
    if (!newHolds) throw new Error(`refusing: only ${Number(held) / 10 ** a.decimals} ${assetKey} is held for the owner (m1:flow -- holds); a withdrawal comes out of the holds`);
    console.log(`withdraw ${human} ${assetKey.toUpperCase()}\n  from  ${w.address} (agent)\n  to    ${to}\n  wallet ${assetKey} ${Number(bal) / 10 ** a.decimals} → ${Number(bal - amount) / 10 ** a.decimals}; owner hold ${Number(held) / 10 ** a.decimals} → ${Number(held - amount) / 10 ** a.decimals}`);
  }
  if (!yes) return void console.log("  (preview — not sent; pause the agent with `touch KILL`, then add --yes-mainnet)");
  if (!killFilePresent()) throw new Error(`refusing: pause the agent first (touch ${killPath()}) so the two never send at once`);

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const typed = (await rl.question(`Type the LAST 6 characters of the destination to send: `)).trim();
  rl.close();
  if (typed !== to.slice(-6)) throw new Error("cancelled: nothing sent");

  // The prices for the USD record, read before sending: if one can't be read, nothing is sent
  // (a withdrawal the agent can't account for would read as a loss and halt it).
  // USDCx is valued at $1 (the agent's own peg checks read 0.998-1.000); sBTC at the BTC price.
  const usdPerStx = assetKey === "stx" ? 0 : await stxPriceUsd();
  if (assetKey !== "stx" && !(usdPerStx > 0)) throw new Error("refusing: STX/USD price unreadable; nothing sent");
  const usdPerToken = assetKey === "sbtc" ? await btcPriceUsd() : 1;
  if (!(usdPerToken > 0)) throw new Error("refusing: BTC/USD price unreadable; nothing sent");
  const nonce = await fetchNonce({ address: w.address, network: w.network });
  let tx;
  if (assetKey === "stx") {
    tx = await makeSTXTokenTransfer({ recipient: to, amount, senderKey: w.key, network: w.network, fee: FEE_USTX, nonce, memo: "owner withdrawal" });
  } else {
    const [contract, name] = a.asset.split("::");
    const [addr, cname] = contract.split(".");
    tx = await makeContractCall({
      contractAddress: addr, contractName: cname, functionName: "transfer",
      functionArgs: [Cl.uint(amount), Cl.principal(w.address), Cl.principal(to), Cl.none()],
      postConditions: [Pc.principal(w.address).willSendEq(amount).ft(contract as `${string}.${string}`, name)],
      postConditionMode: PostConditionMode.Deny,
      senderKey: w.key, network: w.network, fee: FEE_USTX, nonce,
    });
  }
  const res = await broadcastTransaction({ transaction: tx, network: w.network });
  if (!("txid" in res)) throw new Error(`broadcast failed: ${JSON.stringify(res)}`);
  const txid = res.txid.startsWith("0x") ? res.txid : `0x${res.txid}`;
  console.log(`sent: ${txid} — confirming…`);
  if (assetKey !== "stx") console.log("  This keeps checking until the transfer confirms or fails. Do NOT run the command again meanwhile (the holds are only reduced after confirmation).");
  const c = await waitConfirmed(w.network, txid, assetKey === "stx" ? 100 : Infinity);
  if (!c) { // STX only: ~10 minutes
    console.log(`still pending after 10 minutes; record it later with: npm run m1:flow -- add ${txid}`);
    process.exitCode = 1;
    return;
  }
  console.log(`status: ${c.status}`);
  if (c.status !== "success") {
    console.log("  not successful: nothing moved except the fee; nothing recorded, holds unchanged. Keep KILL on and check before retrying.");
    process.exitCode = 1;
    return;
  }
  if (assetKey === "stx") {
    const r = addCapitalFlow({ t: c.t, txid, stx: -human, note: "owner withdrawal" });
    console.log(`recorded as a capital flow (${r})`);
  } else {
    const flow = tokenWithdrawalFlow(c.t, txid, assetKey, amount, a.decimals, usdPerToken, usdPerStx);
    const r = addCapitalFlow(flow);
    console.log(`recorded as a capital flow (${r}): $${(-flow.usd).toFixed(2)} at STX $${usdPerStx.toFixed(4)}${assetKey === "sbtc" ? `, BTC $${usdPerToken.toFixed(0)}` : ""}`);
    saveOwnerHolds(newHolds!);
    console.log(`owner holds reduced by ${human} ${assetKey}`);
  }
  console.log(`flows now: ${loadCapitalFlows().map((f) => `${f.stx.toFixed(2)}${f.asset ? ` (${f.asset})` : ""}`).join(", ")}`);
  if (isPublishConfigured()) await publishMetrics();
  console.log("Resume the agent when done: rm /opt/deepstack/KILL");
}

main().catch((e) => {
  console.error(`error: ${(e as Error).message}`);
  process.exitCode = 1;
});
