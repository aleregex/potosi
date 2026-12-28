/**
 * The desk that sells test bonds for test USDC on testnet: what `SorobanClient`
 * reads of it and the two calls a visitor makes. contracts/desk decides the
 * price and every refusal.
 */
import type { Address } from "../client";
import type { Desk, Purchase } from "../desk";
import { PotosiError } from "../errors";
import { encodeAddress, encodeAmount, findEvent, readAmount, readBought, readInteger } from "./codec";
import { transactionUrl, type Deployment } from "./deployment";
import type { SorobanNetwork } from "./network";
import type { AccountSigner, Signers } from "./signer";

const balance = (network: SorobanNetwork, token: string, account: string) => network.view(token, "balance", [encodeAddress(account)]).then(readAmount);

export async function readDesk(network: SorobanNetwork, user: Address): Promise<Desk> {
  const { desk, bond, price } = network.deployment;
  if (desk === null) return { available: false };
  const [value, limit, stock, usdc] = await Promise.all([
    network.view(price, "nav_accrued").then(readAmount),
    // Zero is how the price contract says that its value is too old, and the desk asks it the same.
    network.view(price, "max_ltv_bps").then(readInteger),
    balance(network, bond, desk.contractId),
    balance(network, desk.usdc, user),
  ]);
  return { available: true, contract: desk.contractId, simulated: false, price: limit === 0 ? null : value, stock, usdc };
}

/** The desk and who signs for the user, or why there is nothing to call. */
function ready(network: SorobanNetwork, signers: Signers, signer: Address, user: Address): { desk: NonNullable<Deployment["desk"]>; signing: AccountSigner } {
  const { desk } = network.deployment;
  if (desk === null) throw new PotosiError("NotAvailable");
  const signing = signer === user ? signers(user) : null;
  if (signing === null) throw new PotosiError("NotAuthorized");
  return { desk, signing };
}

export async function buyAtDesk(network: SorobanNetwork, signers: Signers, signer: Address, { user, usdc, minBonds }: { user: Address; usdc: bigint; minBonds: bigint }): Promise<Purchase> {
  const { desk, signing } = ready(network, signers, signer, user);
  const call = { contractId: desk.contractId, method: "buy", args: [encodeAddress(user), encodeAmount(usdc), encodeAmount(minBonds)] };
  return network.exclusively(user, async () => {
    let expected: ReturnType<typeof readBought> | null = null;
    const { hash, time, events } = await signing.send(call, (dryRun) => {
      // Proves the reply can be read before anything is sent.
      expected = readBought(findEvent(dryRun, desk.contractId, "bought"));
    });
    const applied = findEvent(events, desk.contractId, "bought");
    // What the contract reports it did, which may differ from the dry run if the value moved in between.
    const bought = applied === null ? expected! : readBought(applied);
    return { buyer: user, ...bought, hash, time, simulated: false, explorerUrl: transactionUrl(hash) };
  });
}

/** After a try whose end is not known this only asks for what is missing. */
export async function takeUsdc(network: SorobanNetwork, signers: Signers, signer: Address, { user, amount }: { user: Address; amount: bigint }): Promise<void> {
  const { desk, signing } = ready(network, signers, signer, user);
  await network.exclusively(user, async () => {
    const held = await balance(network, desk.usdc, user);
    if (held < amount) await signing.send({ contractId: desk.usdc, method: "faucet", args: [encodeAddress(user), encodeAmount(amount - held)] });
  });
}
