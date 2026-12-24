/** The run of scripts/x402-demo.ts. */
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import { identityKeypair, TESTNET_HORIZON_URL, TESTNET_RPC_URL } from "../../services/x402-api/config.ts";
import { ledgerSeconds } from "../../services/x402-api/ledger-time.ts";
import {
  encodeHeader,
  PRICE_PER_CALL,
  type PaymentRequirements,
  type SettlementResponse,
  type VerifyResponse,
} from "../../services/x402-api/protocol.ts";
import { account, balance, BOND, position, PTSI, send, sleep, VAULT, type Signer } from "./break-it-net.ts";
import {
  chooseRequirements,
  get,
  NEW_CONNECTION,
  paymentPayload,
  signTransfer,
  type Answer,
  type SignOptions,
} from "./x402-client.ts";
import { DOLLARS, fundWithDollars } from "./x402-funds.ts";

const SERVER = fileURLToPath(new URL("../../services/x402-api/main.ts", import.meta.url));

const failures: string[] = [];
function expect(ok: boolean, what: string): void {
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
}

interface Server {
  url: string;
  process: ChildProcess;
}

/** Starts the API on a free port with the facilitator's identity of the temporary config directory. */
function startServer(recipient: Signer, facilitator: Signer, network?: string): Promise<Server> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    X402_PORT: "0",
    X402_HOST: "127.0.0.1",
    X402_PAY_TO: recipient.address,
    X402_FACILITATOR_IDENTITY: facilitator.name,
    X402_FACILITATOR_CONFIG_DIR: facilitator.options[1],
    X402_NETWORK: network ?? "",
  };
  // Only the throwaway identity, whatever the shell has configured.
  for (const name of ["X402_FACILITATOR_SECRET", "X402_RPC_URL", "X402_HORIZON_URL", "X402_PUBLIC_URL"]) {
    delete env[name];
  }
  const child = spawn(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", SERVER], { env, stdio: ["ignore", "pipe", "pipe"] });
  const stop = () => child.kill();
  process.once("exit", stop);
  child.once("exit", () => process.removeListener("exit", stop));
  return new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error(`the server did not start:\n${output}`)), 60_000);
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      const url = output.match(/listening on (http:\/\/\S+)\n/)?.[1];
      if (url) {
        clearTimeout(timer);
        resolve({ url, process: child });
      }
    };
    child.stdout.on("data", read);
    child.stderr.on("data", (chunk: Buffer) => {
      read(chunk);
      // The server's own account of each refusal.
      for (const line of chunk.toString().split("\n")) if (line) console.log(`  server: ${line.slice(0, 200)}`);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`the server exited with ${code}: ${output.trim()}`));
    });
  });
}

function stopServer(server: Server): Promise<void> {
  if (server.process.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    server.process.once("exit", () => resolve());
    server.process.kill();
  });
}

const reasonOf = (answer: Answer) => (answer.body as { error?: string } | undefined)?.error;

const show = (units: bigint) => `${units / 10_000_000n}.${(units % 10_000_000n).toString().padStart(7, "0")}`;

/** A PTSI balance, read again while the node that answers is behind. */
function settled(address: string, wanted: bigint): bigint {
  let found = balance(PTSI, address);
  for (let attempt = 0; attempt < 5 && found !== wanted; attempt++) {
    sleep(3_000);
    found = balance(PTSI, address);
  }
  return found;
}

interface Horizon {
  successful: boolean;
  source_account: string;
  fee_account: string;
  fee_charged: string;
}

async function onHorizon(hash: string): Promise<Horizon | null> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const response = await fetch(`${TESTNET_HORIZON_URL}/transactions/${hash}`, {
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok) return (await response.json()) as Horizon;
    sleep(2_000);
  }
  return null;
}

async function post(url: string, body: unknown): Promise<VerifyResponse & SettlementResponse> {
  const response = await fetch(url, {
    method: "POST",
    headers: { ...NEW_CONNECTION, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  return (await response.json()) as VerifyResponse & SettlementResponse;
}

/** Gives the payments back, repays and withdraws, so that no position stays open in the vault. */
function tidy(payer: Signer, recipient: Signer): void {
  console.log("\n=== tidying up");
  const received = balance(PTSI, recipient.address);
  if (received > 0n) {
    send("the recipient gives the payments back", PTSI, recipient, [
      ...["transfer", "--from", recipient.address, "--to", payer.address, "--amount", `${received}`],
    ]);
  }
  const { debt } = position(payer.address);
  send("the payer repays", VAULT, payer, ["repay", "--user", payer.address, "--amount", `${debt}`]);
  const { collateral } = position(payer.address);
  send("the payer withdraws the collateral", VAULT, payer, [
    ...["withdraw", "--user", payer.address, "--amount", `${collateral}`],
  ]);
  const left = position(payer.address);
  expect(left.debt === 0n && left.collateral === 0n, "no debt and no collateral are left behind");
}

export async function demo(): Promise<number> {
  console.log(`x402:demo on Stellar testnet, PTSI ${PTSI}`);
  console.log("\nAccounts");
  const payerIdentity = account("payer");
  const recipient = account("recipient");
  const facilitator = account("facilitator");

  console.log("\nSetup: PTSI for the payer through the vault");
  fundWithDollars(payerIdentity);

  const rpcServer = new rpc.Server(TESTNET_RPC_URL, { timeout: 15_000 });
  const payer: Keypair = identityKeypair(payerIdentity.name, payerIdentity.options[1]);
  const options: SignOptions = { server: rpcServer, payer, ledgerSeconds: await ledgerSeconds(TESTNET_HORIZON_URL) };

  console.log("\n=== the server refuses to start on mainnet");
  const refused = await startServer(recipient, facilitator, "stellar:pubnet").then(
    async (server) => {
      await stopServer(server);
      return "it started";
    },
    (error: Error) => error.message,
  );
  console.log(`  ${refused.split("\n")[0]}`);
  expect(refused.includes("Mainnet and other networks are refused"), "X402_NETWORK=stellar:pubnet is refused");

  let server = await startServer(recipient, facilitator);
  const url = `${server.url}/price`;
  console.log(`\nServer ${server.url}, facilitator ${facilitator.address}`);

  const payerStart = settled(payerIdentity.address, DOLLARS);
  const recipientStart = balance(PTSI, recipient.address);
  console.log(`PTSI before: payer ${show(payerStart)}, recipient ${show(recipientStart)}`);
  expect(payerStart === DOLLARS && recipientStart === 0n, "the payer holds 1 PTSI and the recipient none");

  console.log("\n=== a call without payment");
  const unpaid = await get(url);
  console.log(`  HTTP ${unpaid.status}`);
  console.log(`  PAYMENT-REQUIRED: ${JSON.stringify(unpaid.required)}`);
  const requirements: PaymentRequirements = chooseRequirements(unpaid.required, {
    asset: PTSI,
    maxAmount: PRICE_PER_CALL,
  });
  expect(unpaid.status === 402 && requirements.payTo === recipient.address, "402 asking 0.01 PTSI for the recipient");

  const sign = async (instead?: SignOptions["instead"]) =>
    paymentPayload(requirements, await signTransfer(requirements, { ...options, instead }), unpaid.required?.resource);

  console.log("\n=== a paid call");
  const payment = await sign();
  const header = encodeHeader(payment);
  const verified = await post(`${server.url}/verify`, {
    x402Version: 2,
    paymentPayload: payment,
    paymentRequirements: requirements,
  });
  console.log(`  POST /verify: ${JSON.stringify(verified)}`);
  expect(verified.isValid === true && verified.payer === payer.publicKey(), "/verify accepts it and moves nothing");
  expect(balance(PTSI, recipient.address) === 0n, "the recipient still has nothing after /verify");
  const paid = await get(url, header);
  console.log(`  HTTP ${paid.status} ${JSON.stringify(paid.body)}`);
  console.log(`  PAYMENT-RESPONSE: ${JSON.stringify(paid.settlement)}`);
  const hash = paid.settlement?.transaction ?? "";
  expect(paid.status === 200 && paid.settlement?.success === true && /^[0-9a-f]{64}$/.test(hash), "200 with data and hash");
  const recorded = hash ? await onHorizon(hash) : null;
  console.log(`  Horizon: successful ${recorded?.successful}, fee ${recorded?.fee_charged} stroops paid by ${recorded?.fee_account}`);
  expect(
    recorded?.successful === true && recorded.fee_account === facilitator.address,
    "the transaction succeeded and the facilitator paid its fee",
  );
  const recipientPaid = settled(recipient.address, recipientStart + PRICE_PER_CALL);
  const payerPaid = settled(payerIdentity.address, payerStart - PRICE_PER_CALL);
  console.log(`PTSI after: payer ${show(payerPaid)}, recipient ${show(recipientPaid)}`);
  expect(recipientPaid === recipientStart + PRICE_PER_CALL, "the recipient has 0.01 PTSI more");
  expect(payerPaid === payerStart - PRICE_PER_CALL, "the payer has 0.01 PTSI less");

  /** A request that must be refused for `reason`, with nothing moved. */
  async function rejected(title: string, sent: string, status: number, reason: string) {
    console.log(`\n=== refused: ${title}`);
    const answer = await get(url, sent);
    console.log(`  HTTP ${answer.status} ${JSON.stringify(answer.body)}`);
    expect(answer.status === status && reasonOf(answer) === reason, `${status} ${reason}`);
    expect(answer.settlement?.success === false && answer.settlement.transaction === "", "nothing was broadcast");
  }
  const stranger = Keypair.random().publicKey();
  const refusals = "invalid_exact_stellar_payload_";

  await rejected("the same payment again", header, 402, "duplicate_settlement");
  await rejected("too small (0.009 PTSI)", encodeHeader(await sign({ amount: 90_000n })), 402, `${refusals}wrong_amount`);
  await rejected("more than asked (0.02 PTSI; the scheme requires the exact amount)", encodeHeader(await sign({ amount: 200_000n })), 402, `${refusals}wrong_amount`);
  await rejected("another asset (the test bond)", encodeHeader(await sign({ asset: BOND })), 402, `${refusals}wrong_asset`);
  await rejected("another recipient", encodeHeader(await sign({ payTo: stranger })), 402, `${refusals}wrong_recipient`);
  await rejected("an expired authorization", encodeHeader(await sign({ ledgers: -1 })), 402, `${refusals}simulation_failed`);
  await rejected("an authorization that lasts too long", encodeHeader(await sign({ ledgers: 1_000 })), 402, "invalid_exact_stellar_signature_expiration_too_far");
  await rejected("not base64 JSON", "this is not a payment", 400, "invalid_payload");
  await rejected("a transaction that is not one", encodeHeader({ ...payment, payload: { transaction: "AAAA" } }), 400, `${refusals}malformed`);
  const other = await sign();
  await rejected("another network in the payment", encodeHeader({ ...other, accepted: { ...requirements, network: "stellar:pubnet" } }), 402, "network_mismatch");
  await rejected("signed for mainnet, labelled testnet", encodeHeader(await sign({ passphrase: Networks.PUBLIC })), 402, `${refusals}simulation_failed`);

  console.log("\n=== refused: the facilitator serves no other terms");
  const foreign = await post(`${server.url}/settle`, {
    x402Version: 2,
    paymentPayload: other,
    paymentRequirements: { ...requirements, payTo: stranger },
  });
  console.log(`  POST /settle: ${JSON.stringify(foreign)}`);
  expect(foreign.success === false && foreign.errorReason === "invalid_payment_requirements", "invalid_payment_requirements");

  console.log("\n=== two requests at once with one payment");
  const before = balance(PTSI, recipient.address);
  const twice = encodeHeader(await sign());
  const both = await Promise.all([get(url, twice), get(url, twice)]);
  for (const answer of both) console.log(`  HTTP ${answer.status} ${JSON.stringify(answer.settlement)}`);
  const served = both.filter((answer) => answer.status === 200);
  const turned = both.filter((answer) => answer.status === 402 && reasonOf(answer) === "duplicate_settlement");
  expect(served.length === 1 && turned.length === 1, "one is served, the other gets duplicate_settlement");
  const after = settled(recipient.address, before + PRICE_PER_CALL);
  expect(after === before + PRICE_PER_CALL, `charged once: recipient ${show(before)} -> ${show(after)}`);

  console.log("\n=== refused: a used payment after the server restarts (its memory is gone)");
  await stopServer(server);
  server = await startServer(recipient, facilitator);
  const replayed = await get(`${server.url}/price`, header);
  console.log(`  HTTP ${replayed.status} ${JSON.stringify(replayed.body)}`);
  expect(
    replayed.status === 402 && reasonOf(replayed) === `${refusals}simulation_failed`,
    "the network itself refuses the used authorization",
  );
  await stopServer(server);

  const payerEnd = balance(PTSI, payerIdentity.address);
  const recipientEnd = balance(PTSI, recipient.address);
  console.log(`\nPTSI at the end: payer ${show(payerEnd)}, recipient ${show(recipientEnd)}`);
  expect(recipientEnd === 2n * PRICE_PER_CALL && payerEnd === DOLLARS - 2n * PRICE_PER_CALL, "two calls paid, no more");
  tidy(payerIdentity, recipient);

  console.log(failures.length === 0 ? "\nx402:demo: PASSED" : `\nx402:demo: FAILED\n  ${failures.join("\n  ")}`);
  return failures.length === 0 ? 0 : 1;
}
