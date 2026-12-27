/**
 * The paid price API with its own x402 facilitator, on Stellar testnet.
 *
 * Usage: pnpm x402:api
 *
 * Configuration comes from the environment (.env.example). See docs/x402.md.
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Networks, rpc } from "@stellar/stellar-sdk";
import { facilitatorKeypair, readConfig } from "./config.ts";
import { Facilitator } from "./facilitator.ts";
import { createHandler } from "./handler.ts";
import { ledgerSeconds } from "./ledger-time.ts";
import { readPrices } from "./prices.ts";
import { buildRequirements } from "./protocol.ts";

async function main() {
  const config = readConfig(process.env);
  const deployment = JSON.parse(
    readFileSync(new URL("../../deployments/testnet.json", import.meta.url), "utf8"),
  ) as { network: string; ptsi: { contractId: string }; price: { contractId: string } };
  if (deployment.network !== "testnet") throw new Error("deployments/testnet.json is not for testnet");

  const server = new rpc.Server(config.rpcUrl, { timeout: 15_000 });
  const { passphrase } = await server.getNetwork();
  if (passphrase !== Networks.TESTNET) {
    throw new Error("the RPC server is not on Stellar testnet. Mainnet and other networks are refused.");
  }

  const signer = facilitatorKeypair(process.env);
  const requirements = buildRequirements(deployment.ptsi.contractId, config.payTo);
  const facilitator = new Facilitator({
    rpc: server,
    signer,
    offered: requirements,
    ledgerSeconds: () => ledgerSeconds(config.horizonUrl),
    maxFeeStroops: config.maxFeeStroops,
    dailyPerPayer: config.dailyPerPayer,
    dailyTotal: config.dailyTotal,
  });

  const http = createServer();
  http.listen(config.port, config.host, () => {
    const address = http.address();
    const port = typeof address === "object" && address ? address.port : config.port;
    const url = config.publicUrl ?? `http://${config.host}:${port}`;
    const resource = {
      url: `${url}/price`,
      description: "Potosí bond price with interest, market price and borrowing limit (testnet)",
      mimeType: "application/json",
      serviceName: "Potosi price API",
    };
    const data = () => readPrices(server, deployment.price.contractId);
    http.on("request", createHandler({ requirements, resource, facilitator, data }));
    console.log(`facilitator ${signer.publicKey()}, payments to ${config.payTo}`);
    console.log(`listening on http://${config.host}:${port}`);
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => process.exit(0));
  }
}

main().catch((error: unknown) => {
  console.error(`x402-api: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
