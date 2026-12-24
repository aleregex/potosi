/** The three commands of `pnpm cctp`, over the real networks. */
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  FAST,
  formatUnits,
  maxFee,
  parseCommand,
  SEPOLIA,
  STANDARD,
  USAGE,
  type Command,
} from "./cctp.ts";
import { addressOfKey, evmClient, evmPort } from "./cctp-evm.ts";
import {
  advance,
  isFinished,
  nothingAtStake,
  Waiting,
  type Ports,
  type Transfer,
} from "./cctp-flow.ts";
import { irisPort, quoteFee } from "./cctp-iris.ts";
import { stellarClient, stellarSettings } from "./cctp-stellar.ts";
import { store } from "./cctp-store.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example and docs/cctp.md.`);
  return value;
}

export async function main(args: string[], log = console.log): Promise<number> {
  const command = parseCommand(args);
  if (command.command === "help") {
    log(USAGE);
    return 0;
  }

  const rpcUrl = process.env.POTOSI_EVM_RPC_URL || SEPOLIA.defaultRpcUrl;
  const settings = stellarSettings(process.env, ROOT);
  const evm = evmClient(rpcUrl);
  const stellar = stellarClient(settings);
  const transfers = store(`${ROOT}.potosi/cctp`);
  evm.assertNetwork();
  await stellar.assertNetwork();

  if (command.command === "status") return status(command);

  const ports: Ports = {
    evm: evmPort(rpcUrl, () => required("POTOSI_EVM_PRIVATE_KEY")),
    iris: irisPort,
    stellar: stellar.port(log),
    save: transfers.save,
    log,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  };
  const release = transfers.lock();
  process.on("exit", release);
  return command.command === "send" ? send(command) : resume();

  function destinationNamed(to: string | undefined): string {
    return to || process.env.POTOSI_CCTP_DESTINATION || settings.identity;
  }

  async function status({ to }: { to?: string }): Promise<number> {
    const owner = required("POTOSI_EVM_ADDRESS");
    log("Ethereum Sepolia");
    log(`  wallet  ${owner}`);
    log(`  ETH     ${formatUnits(evm.weiOf(owner), 18)}`);
    log(`  USDC    ${formatUnits(evm.usdcOf(owner), 6)}`);
    log("Stellar testnet");
    const named = destinationNamed(to);
    if (named === settings.identity && !stellar.addressOf(named)) {
      log(`  destination  ${named}: not created yet, send creates it`);
    } else {
      const destination = stellar.destinationOf(named);
      const held = await stellar.usdcOf(destination);
      log(`  destination  ${destination}`);
      log(`  USDC         ${held === null ? "none: no account or no trustline yet" : formatUnits(held, 7)}`);
    }
    for (const transfer of transfers.all().filter((t) => !isFinished(t))) {
      log(`Unfinished: ${describe(transfer)}. Run pnpm cctp resume.`);
    }
    return 0;
  }

  async function send(command: Command & { command: "send" }): Promise<number> {
    const unfinished = transfers.all().filter((t) => !isFinished(t));
    const inFlight = unfinished.find((t) => !nothingAtStake(t));
    if (inFlight) {
      log(`Unfinished: ${describe(inFlight)}. Run pnpm cctp resume first.`);
      return 1;
    }
    const owner = required("POTOSI_EVM_ADDRESS");
    if (addressOfKey(required("POTOSI_EVM_PRIVATE_KEY")).toLowerCase() !== owner.toLowerCase()) {
      throw new Error("POTOSI_EVM_PRIVATE_KEY is not the key of POTOSI_EVM_ADDRESS");
    }
    const usdc = evm.usdcOf(owner);
    if (usdc < command.amount) {
      throw new Error(`the wallet holds ${formatUnits(usdc, 6)} USDC: see "Funding" in docs/cctp.md`);
    }
    if (evm.weiOf(owner) === 0n) {
      throw new Error('the wallet holds no test ETH for the fees: see "Funding" in docs/cctp.md');
    }
    const named = destinationNamed(command.to);
    // An identity of the project gets what it needs to receive; an address must have it.
    await stellar.ensureIdentity(settings.identity, log);
    let destination = stellar.destinationOf(named);
    if (!stellar.isAddress(named)) destination = await stellar.ensureIdentity(named, log);
    await ports.stellar.prepare(destination);
    const finality = command.fast ? FAST : STANDARD;
    const fee = maxFee(command.amount, await quoteFee(finality));

    for (const old of unfinished) {
      transfers.save({ ...old, step: "failed", note: "replaced by a newer send before any burn" });
    }
    const transfer: Transfer = {
      version: 1,
      id: `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(3).toString("hex")}`,
      createdAt: new Date().toISOString(),
      amount: String(command.amount),
      maxFee: String(fee),
      finality,
      owner,
      destination,
      step: "created",
    };
    transfers.save(transfer);
    log(`Sending ${formatUnits(command.amount, 6)} USDC to ${destination} (fee at most ${formatUnits(fee, 6)})`);
    return run(transfer);
  }

  async function resume(): Promise<number> {
    const unfinished = transfers.all().filter((t) => !isFinished(t));
    if (!unfinished.length) {
      log("Nothing to resume.");
      return 0;
    }
    let worst = 0;
    for (const transfer of unfinished) {
      log(`Resuming ${describe(transfer)}`);
      worst = Math.max(worst, await run(transfer));
    }
    return worst;
  }

  /** 0 done, 1 failed, 2 still waiting. */
  async function run(transfer: Transfer): Promise<number> {
    try {
      await advance(transfer, ports);
    } catch (error) {
      if (!(error instanceof Waiting)) throw error;
      log(`  ${error.message}. Run pnpm cctp resume.`);
      return 2;
    }
    if (transfer.step === "failed") {
      log(`  ${transfer.note}`);
      return 1;
    }
    log(`Done. Sepolia burn ${transfer.burn?.hash}`);
    log(`      Stellar mint ${transfer.mintHash ?? "(made elsewhere; hash unknown)"}`);
    return 0;
  }
}

function describe(transfer: Transfer): string {
  const amount = formatUnits(BigInt(transfer.amount), 6);
  return `${amount} USDC to ${transfer.destination}, at step "${transfer.step}"`;
}
