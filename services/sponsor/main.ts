/**
 * `pnpm sponsor`: pays the network fee of passkey accounts on Stellar testnet.
 * The secret key comes from POTOSI_SPONSOR_SECRET and is never printed.
 */
import { testnetChain } from "./chain.ts";
import { readConfig } from "./config.ts";
import { sponsorServer } from "./server.ts";

try {
  const config = readConfig(process.env);
  const chain = testnetChain(config.rpcUrl, config.keypair, config.maxFee);
  const server = sponsorServer({ config, chain, log: (line) => console.log(`${new Date().toISOString()} ${line}`) });
  server.listen(config.port, () => {
    console.log(`Sponsor ${config.keypair.publicKey()} on testnet, port ${config.port}, for ${config.origins.join(", ")}`);
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : "The sponsor could not start.");
  process.exitCode = 1;
}
