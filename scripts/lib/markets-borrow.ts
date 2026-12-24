/** How the market scripts get PTSI: test bonds, locked in the vault, then minted. */
import { balance, BOND, position, send, VAULT, type Signer } from "./break-it-net.ts";
import { mintTerms } from "./markets-net.ts";
import { BPS } from "../../lib/potosi/units.ts";
import { ONE, show } from "./peg.ts";

/** How long to wait for the price reporter, which publishes every 30 minutes. */
const PRICE_WAIT_MS = 40 * 60_000;

/** The price terms, waiting for the reporter if the readings have expired. */
export async function waitForTerms() {
  const until = Date.now() + PRICE_WAIT_MS;
  for (;;) {
    const terms = mintTerms();
    if (terms && terms.ltv > 0n) return terms;
    if (Date.now() > until) {
      throw new Error("the price contract gives no price: is the reporter (report-nav.ts) running?");
    }
    console.log("  the price contract gives no price: waiting a minute for the reporter");
    await new Promise((resolve) => setTimeout(resolve, 60_000));
  }
}

/** Gives `signer` test bonds until it holds `amount`. Returns the hash, if one was needed. */
export function ensureBonds(who: string, signer: Signer, amount: bigint): string | null {
  const missing = amount - balance(BOND, signer.address);
  if (missing <= 0n) return null;
  return send(`${who}: faucet ${show(missing)} TBOND`, BOND, signer, [
    ...["faucet", "--to", signer.address, "--amount", `${missing}`],
  ]);
}

/**
 * Mints `amount` PTSI for `signer`, locking enough test bonds first: a tenth
 * more than the limit needs. Returns the hashes of what it sent, by step.
 */
export async function borrow(who: string, signer: Signer, amount: bigint) {
  const sent: Record<string, string> = {};
  const { price, ltv } = await waitForTerms();
  const { collateral, debt } = position(signer.address);
  const needed = ((debt + amount) * ONE * BPS) / (price * ltv);
  // Whole bonds.
  const target = ((needed * 11n) / 10n / ONE + 1n) * ONE;
  const call = (name: string, value: bigint) => [
    ...[name, "--user", signer.address, "--amount", `${value}`],
  ];
  if (target > collateral) {
    const faucet = ensureBonds(who, signer, target - collateral);
    if (faucet) sent.bondFaucet = faucet;
    const label = `${who}: lock ${show(target - collateral)} bonds`;
    sent.deposit = send(label, VAULT, signer, call("deposit", target - collateral));
  }
  sent.mint = send(`${who}: mint ${show(amount)} PTSI`, VAULT, signer, call("mint", amount));
  return sent;
}
