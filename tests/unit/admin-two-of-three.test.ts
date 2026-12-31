// @vitest-environment node
import { readFileSync } from "node:fs";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  TESTNET_PASSPHRASE,
  afterSteps,
  assertTestnet,
  checkNames,
  notTwoOfThree,
  setupSteps,
  shape,
  warnings,
  type AccountSigners,
} from "../../scripts/lib/admin-two-of-three";

const [ADMIN, SECOND, THIRD] = [0, 1, 2].map(() => Keypair.random().publicKey());
const names = { admin: "potosi-issuer", second: "potosi-admin-2", third: "potosi-admin-3" };

const key = (address: string, weight = 1, type = "ed25519_public_key") => ({ key: address, weight, type });
const account = (threshold: number, ...signers: AccountSigners["signers"][number][]): AccountSigners => ({
  thresholds: { low_threshold: threshold, med_threshold: threshold, high_threshold: threshold },
  signers,
});
/** As Horizon shows the testnet admin today. */
const ONE_KEY = account(0, key(ADMIN));
const TWO_OF_THREE = account(2, key(SECOND), key(THIRD), key(ADMIN));

describe("whether the account needs 2 of 3", () => {
  it("says yes to three keys of weight 1 and thresholds of 2", () => {
    expect(notTwoOfThree(TWO_OF_THREE)).toEqual([]);
    expect(shape(TWO_OF_THREE, ADMIN)).toBe("two-of-three");
    // A signer of weight 0 cannot sign: a disabled master key still leaves three.
    expect(notTwoOfThree(account(2, key(ADMIN, 0), key(SECOND), key(THIRD), key(Keypair.random().publicKey())))).toEqual([]);
  });

  it.each<[string, AccountSigners, RegExp]>([
    ["one key", ONE_KEY, /1 signer has weight/],
    ["two keys", account(2, key(ADMIN), key(SECOND)), /2 signers have weight/],
    ["four keys", account(2, key(ADMIN), key(SECOND), key(THIRD), key(Keypair.random().publicKey())), /4 signers/],
    ["thresholds left at zero", account(0, key(ADMIN), key(SECOND), key(THIRD)), /one signature is enough/],
    ["thresholds of 1", account(1, key(ADMIN), key(SECOND), key(THIRD)), /one signature is enough/],
    ["thresholds of 3", account(3, key(ADMIN), key(SECOND), key(THIRD)), /may not be enough/],
    ["a master key that can sign alone", account(2, key(ADMIN, 2), key(SECOND), key(THIRD)), /one signature is enough/],
    ["a signer that is not a key", account(2, key(ADMIN), key(SECOND), key(THIRD, 1, "sha256_hash")), /not an ordinary key/],
  ])("says no to %s", (_, given, why) => {
    expect(notTwoOfThree(given).join("\n")).toMatch(why);
  });

  it("looks at every threshold, the medium one of contract calls included", () => {
    const thresholds = { low_threshold: 2, med_threshold: 1, high_threshold: 2 };
    expect(notTwoOfThree({ ...TWO_OF_THREE, thresholds })).toEqual(["med_threshold 1: one signature is enough"]);
  });
});

describe("what to run", () => {
  it("starts from one key only when that is what the account is", () => {
    expect(shape(ONE_KEY, ADMIN)).toBe("one-key");
    expect(shape(ONE_KEY, SECOND)).toBe("other");
    expect(shape(account(2, key(ADMIN)), ADMIN)).toBe("other");
    expect(shape(account(0, key(ADMIN), key(SECOND)), ADMIN)).toBe("other");
  });

  it("changes both signers and all three thresholds in one transaction", () => {
    const [, set] = setupSteps(names);
    expect(set.commands).toContain('--signer "$(stellar keys public-key potosi-admin-2)" --signer-weight 1');
    expect(set.commands).toContain('--signer "$(stellar keys public-key potosi-admin-3)" --signer-weight 1');
    expect(set.commands).toContain("--low-threshold 2 --med-threshold 2 --high-threshold 2");
    expect(set.commands.match(/stellar tx send/g)).toHaveLength(1);
    expect(set.commands.match(/--sign-with-key/g)).toHaveLength(1);
  });

  it("signs with exactly two keys afterwards, to undo as well", () => {
    for (const { commands } of afterSteps(names)) {
      expect(commands.match(/--sign-with-key [\w-]+/g)).toEqual(["--sign-with-key potosi-issuer", "--sign-with-key potosi-admin-2"]);
    }
    const [, , undo] = afterSteps(names);
    expect(undo.commands.match(/--signer-weight 0/g)).toHaveLength(2);
    expect(undo.commands).toContain("--low-threshold 0 --med-threshold 0 --high-threshold 0");
  });

  it("names testnet in every command that reaches a network, and no secret anywhere", () => {
    const all = [...setupSteps(names), ...afterSteps(names)].map(({ commands }) => commands).join("\n");
    for (const line of all.replace(/\\\n\s*/g, " ").split("\n")) {
      for (const command of line.split(" | ").filter((part) => /^\s*stellar (tx|contract)/.test(part))) {
        expect(command).toContain("--network testnet");
      }
    }
    expect(all).not.toMatch(/keys secret|secret-key|seed|S[A-Z2-7]{55}|mainnet/);
  });

  it("keeps the other folder of a rehearsal in every command", () => {
    const all = setupSteps({ ...names, configDir: "/tmp/reh", account: ADMIN }).map(({ commands }) => commands).join("\n");
    expect(all.match(/stellar (keys|tx) /g)!.length).toBe(all.match(/--config-dir \/tmp\/reh/g)!.length);
    expect(all).toContain(`--check --account ${ADMIN}`);
  });

  it.each([
    [{ ...names, second: "potosi-issuer" }, /three different/],
    [{ ...names, third: "a; rm -rf ." }, /not the name/],
    [{ ...names, admin: "--sign-with-lab" }, /not the name/],
    [{ ...names, configDir: "$(id)" }, /a shell would read/],
  ])("refuses names a shell could read: %j", (given, why) => {
    expect(() => checkNames(given)).toThrow(why);
  });
});

describe("what to decide first", () => {
  it("says loudly that the upkeep breaks while the price sources are the admin's", () => {
    const text = warnings(undefined).join("\n");
    expect(warnings(undefined)[0]).toBe("STOP: THIS WOULD BREAK THE UPKEEP OF THE LIVE DEMO.");
    expect(text).toContain("report-nav.ts");
    expect(text).toContain("Three keys on one computer protect very little");
  });

  it("does not once they have a key of their own", () => {
    expect(warnings(SECOND).join("\n")).not.toContain("STOP");
  });

  it("is for testnet and nothing else", () => {
    expect(TESTNET_PASSPHRASE).toBe(Networks.TESTNET);
    expect(() => assertTestnet("testnet", Networks.TESTNET)).not.toThrow();
    expect(() => assertTestnet("mainnet", Networks.TESTNET)).toThrow(/testnet only/);
    expect(() => assertTestnet("testnet", Networks.PUBLIC)).toThrow(/testnet only/);
  });
});

describe("with two other people who keep their own keys", () => {
  const theirs = { second: SECOND, third: THIRD };

  it("adds their public keys only, and sends each a file to sign", () => {
    checkNames({ ...names, theirs });
    const [add, , , prove] = setupSteps({ ...names, theirs });
    expect(add.commands).toBe(`stellar keys add potosi-admin-2 --public-key ${SECOND}\nstellar keys add potosi-admin-3 --public-key ${THIRD}`);
    const run = prove.commands.split("\n").filter((line) => !line.startsWith("#")).join("\n");
    // Here the admin alone signs: the second signature is made by the other person, on their computer.
    expect(run.match(/--sign-with-key [\w-]+/g)).toEqual(["--sign-with-key potosi-issuer", "--sign-with-key potosi-issuer"]);
    expect(prove.commands).not.toContain("keys generate");
    expect(run.match(/stellar tx send --network testnet signed-potosi-admin-\d\.xdr/g)).toHaveLength(2);
    // Whoever has a wallet extension and no CLI is sent to the section that says how.
    const section = /docs\/running\.md, "([^"]+)"/.exec(prove.commands)![1];
    expect(readFileSync("docs/running.md", "utf8")).toContain(`\n### ${section}\n`);
  });

  it.each([
    [{ second: SECOND, third: SECOND }, /two different keys/],
    [{ second: SECOND, third: `S${"A".repeat(55)}` }, /not a public key/],
  ])("refuses %j", (given, why) => expect(() => checkNames({ ...names, theirs: given })).toThrow(why));
});

it("undoes with another person's signature carried as a file", () => {
  const [call, deploy, undo] = afterSteps({ ...names, theirs: { second: SECOND, third: THIRD } });
  for (const { commands } of [call, deploy, undo]) {
    const run = commands.split("\n").filter((line) => !line.startsWith("#")).join("\n");
    expect(run.match(/--sign-with-key [\w-]+/g)).toEqual(["--sign-with-key potosi-issuer"]);
    expect(run).toMatch(/stellar tx send --network testnet signed-\w+\.xdr$/);
  }
});
