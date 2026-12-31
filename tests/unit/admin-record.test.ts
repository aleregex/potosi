// @vitest-environment node
import { Account, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { adminProblems, holderProblems, liveSignerProblems, parseHolder, type AdminRecord } from "../../scripts/lib/admin-record";

const [admin, second, third] = [0, 1, 2].map(() => Keypair.random());
const keys = [admin, second, third].map((key) => key.publicKey());
const holders = keys.map((key, at) => ({ key, who: `holder ${at}`, relation: "a test" }));

/** A record with the transaction that `pnpm admin:signers` prints, or a changed one. */
function record({ threshold = 2, added = [second, third], signer = admin, masterWeight }: { threshold?: number; added?: Keypair[]; signer?: Keypair; masterWeight?: number } = {}): AdminRecord {
  const builder = new TransactionBuilder(new Account(admin.publicKey(), "1"), { fee: "200", networkPassphrase: Networks.TESTNET });
  added.forEach((key, at) =>
    builder.addOperation(
      Operation.setOptions({
        signer: { ed25519PublicKey: key.publicKey(), weight: 1 },
        ...(at === added.length - 1 ? { lowThreshold: threshold, medThreshold: threshold, highThreshold: threshold, masterWeight } : {}),
      }),
    ),
  );
  const transaction = builder.setTimeout(0).build();
  transaction.sign(signer);
  return {
    about: "a test",
    network: "testnet",
    account: admin.publicKey(),
    signers: holders,
    recordedAt: "2026-12-30T00:00:00Z",
    transaction: { hash: Buffer.from(transaction.hash()).toString("hex"), createdAt: "2026-12-30T00:00:00Z", envelopeXdr: transaction.toXdr() },
  };
}

const signers = (threshold: number, listed = keys) => ({
  thresholds: { low_threshold: threshold, med_threshold: threshold, high_threshold: threshold },
  signers: listed.map((key) => ({ key, weight: 1, type: "ed25519_public_key" })),
});

describe("the record of who signs for the admin", () => {
  it("accepts the change to 2 of 3", () => expect(adminProblems(record(), admin.publicKey())).toEqual([]));

  it.each<[string, AdminRecord, RegExp]>([
    ["thresholds of 1", record({ threshold: 1 }), /thresholds to 2/],
    ["one key added", record({ added: [second] }), /two other recorded keys/],
    ["keys that are not the holders'", record({ added: [second, Keypair.random()] }), /two other recorded keys/],
    ["a signature of another key", record({ signer: second }), /did not sign/],
    ["a change to the admin's own weight", record({ masterWeight: 0 }), /own key/],
    ["another hash", { ...record(), transaction: { ...record().transaction, hash: "0".repeat(64) } }, /hash/],
    ["a holder without a relation", { ...record(), signers: [holders[0], holders[1], { ...holders[2], relation: "" }] }, /no holder or no stated relation/],
    ["two holders", { ...record(), signers: holders.slice(0, 2) }, /three different keys/],
  ])("refuses %s", (_, given, why) => expect(adminProblems(given, admin.publicKey()).join("; ")).toMatch(why));

  it("is about the deployed admin and no other", () => {
    expect(adminProblems(record(), second.publicKey()).join()).toContain("not the deployed admin");
  });

  it("is compared with the signers testnet shows", () => {
    expect(liveSignerProblems(record(), signers(2))).toEqual([]);
    expect(liveSignerProblems(record(), signers(0, [admin.publicKey()])).join()).toContain("1 signer has weight");
    expect(liveSignerProblems(record(), signers(2, [keys[0], keys[1], Keypair.random().publicKey()])).join()).toContain("has no holder named");
    expect(holderProblems(holders.slice(0, 2), signers(2)).join()).toContain("three different keys");
  });

  it("takes holders as said on the command line, never a secret key in their place", () => {
    expect(parseHolder(`${keys[0]}:maria:a friend: from school`)).toEqual({ key: keys[0], who: "maria", relation: "a friend: from school" });
    // A holder who does not want to be named is a label.
    expect(parseHolder(`${keys[1]}:signer 2:a co-signer, not named`)).toEqual({ key: keys[1], who: "signer 2", relation: "a co-signer, not named" });
    expect(() => parseHolder(`${keys[0]}:maria`)).toThrow(/--holder/);
    expect(() => parseHolder(`${admin.secret()}:me:author`)).toThrow(/--holder/);
  });
});
