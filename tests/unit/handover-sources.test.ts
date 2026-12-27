// @vitest-environment node
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import deployment from "../../deployments/testnet.json";
import { problems, recordHandover, renameSources, type Facts } from "../../scripts/lib/handover-sources";

const ISSUER = deployment.accounts.admin;
const NEW = Keypair.random().publicKey();
const SOURCES = deployment.testOracles.map(({ contractId }) => contractId);
const good: Facts = {
  newAdmin: NEW,
  funded: true,
  productAdmins: { price: ISSUER, vault: ISSUER, PTSI: ISSUER, bond: ISSUER },
  reporter: deployment.accounts.reporter,
  issuerIdentity: ISSUER,
  sourcesIdentity: NEW,
  reads: SOURCES,
  recorded: SOURCES,
  oldestReadingSecs: 600,
  maxAgeSecs: 7_200,
};
const found = (change: Partial<Facts>) => problems({ ...good, ...change }).join("\n");

describe("whether the sources can get this admin", () => {
  it("finds nothing against a key of its own", () => {
    expect(problems(good)).toEqual([]);
  });

  it("refuses a key that controls anything else", () => {
    expect(found({ newAdmin: ISSUER, sourcesIdentity: ISSUER })).toContain("already controls: price, vault, PTSI, bond");
    const reporter = deployment.accounts.reporter;
    expect(found({ newAdmin: reporter, sourcesIdentity: reporter })).toContain("is the reporter");
  });

  it("refuses a secret key without repeating it", () => {
    const secret = Keypair.random().secret();
    expect(found({ newAdmin: secret })).toContain("not a public address");
    expect(found({ newAdmin: secret })).not.toContain(secret);
  });

  it.each<[string, Partial<Facts>, string]>([
    ["the account is not funded", { funded: false }, "does not exist on testnet"],
    ["the CLI has another issuer", { issuerIdentity: NEW }, "potosi-issuer is not the admin"],
    ["the CLI has no issuer", { issuerIdentity: null }, "potosi-issuer is not the admin"],
    ["the CLI lacks the new key", { sourcesIdentity: null }, "potosi-sources is not the new admin"],
    ["the price contract reads others", { reads: [...SOURCES].reverse() }, "does not read the sources"],
    ["the readings are about to expire", { oldestReadingSecs: 6_400 }, "about to expire"],
  ])("stops when %s", (_case, change, text) => {
    expect(found(change)).toContain(text);
  });
});

describe("what is recorded", () => {
  const ids = [1, 2, 3].map((byte) => StrKey.encodeContract(new Uint8Array(32).fill(byte)));
  const before = JSON.stringify(deployment);
  const after = JSON.parse(recordHandover(before, { newAdmin: NEW, contractIds: ids, setOracles: "ab" })) as typeof deployment;

  it("changes the sources and their admin, and keeps the old ones as superseded", () => {
    expect(after.testOracles).toEqual(deployment.testOracles.map((source, index) => ({ ...source, contractId: ids[index] })));
    expect(after.accounts).toEqual({ ...deployment.accounts, sources: NEW });
    expect(after.superseded.contracts).toEqual([{ testOracles: deployment.testOracles }, ...deployment.superseded.contracts]);
  });

  it("changes no product contract", () => {
    const { price, vault, ptsi, bond, markets } = deployment;
    expect(after).toMatchObject({ vault, ptsi, bond, markets });
    expect(after.price).toEqual({ ...price, transactions: { ...("transactions" in price ? (price.transactions as object) : {}), setOracles: "ab" } });
  });

  it("puts each new address where a document names the old one", () => {
    expect(renameSources(`${SOURCES[1]} and ${SOURCES[0]}, ${SOURCES[1]}`, SOURCES, ids)).toBe(`${ids[1]} and ${ids[0]}, ${ids[1]}`);
  });

  it("wants one contract for each source", () => {
    expect(() => recordHandover(before, { newAdmin: NEW, contractIds: ids.slice(1), setOracles: "ab" })).toThrow("one new contract");
  });
});
