/** The command line of scripts/x402-call.ts. */
import { readFileSync } from "node:fs";
import { Keypair, rpc } from "@stellar/stellar-sdk";
import { identityKeypair, TESTNET_HORIZON_URL, TESTNET_RPC_URL } from "../../services/x402-api/config.ts";
import { ledgerSeconds } from "../../services/x402-api/ledger-time.ts";
import { PRICE_PER_CALL } from "../../services/x402-api/protocol.ts";
import { parseCallArgs, USAGE } from "./x402-args.ts";
import { payAndGet } from "./x402-client.ts";

/** A new account with PTSI taken through the vault, in a temporary CLI config directory. */
async function throwawayPayer(): Promise<Keypair> {
  const { account } = await import("./break-it-net.ts");
  const { fundWithDollars } = await import("./x402-funds.ts");
  const payer = account("payer");
  fundWithDollars(payer);
  return identityKeypair(payer.name, payer.options[1]);
}

export async function main(): Promise<number> {
  const options = parseCallArgs(process.argv.slice(2));
  if (options.mode === "help") {
    console.log(USAGE);
    return 0;
  }
  const { ptsi } = JSON.parse(
    readFileSync(new URL("../../deployments/testnet.json", import.meta.url), "utf8"),
  ) as { ptsi: { contractId: string } };
  const payer =
    options.mode === "identity" ? identityKeypair(options.identity, options.configDir) : await throwawayPayer();
  console.log(`payer ${payer.publicKey()}`);

  const server = new rpc.Server(TESTNET_RPC_URL, { timeout: 15_000 });
  const answer = await payAndGet(
    options.url,
    { asset: ptsi.contractId, maxAmount: PRICE_PER_CALL },
    { server, payer, ledgerSeconds: await ledgerSeconds(TESTNET_HORIZON_URL) },
    console.log,
  );
  console.log(`${answer.status}: ${JSON.stringify(answer.body, null, 2)}`);
  if (answer.settlement?.success) console.log(`settlement tx ${answer.settlement.transaction}`);
  return answer.status === 200 && answer.settlement?.success ? 0 : 1;
}
