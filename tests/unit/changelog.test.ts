import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * CHANGELOG.md against what was recorded. The fixture was taken from the git
 * history of deployments/testnet.json, oldest first: `commit` recorded the
 * deployment, and `recordedIn` is the first commit whose file has the id.
 */
interface Contract {
  name: string;
  id: string;
  /** SHA-256 of the code, or null when no record has it. */
  wasm: string | null;
  recordedIn: string;
  new: boolean;
}
interface Deployment {
  name: string;
  commit: string;
  committed: string;
  contracts: Contract[];
}

const read = (path: string) => readFileSync(path, "utf8");
const changelog = read("CHANGELOG.md");
const deployments = JSON.parse(read("tests/unit/testnet-deployments.fixture.json")) as Deployment[];
const blocks = changelog.split(/^## /m).slice(1);

const CONTRACT_ID = /\bC[A-Z2-7]{55}\b/g;
const ids = (text: string) => [...new Set(text.match(CONTRACT_ID) ?? [])].sort();

/** Contracts of Soroswap and Blend that the record names because the pools use them. */
const NOT_OURS: Record<string, string[]> = {
  soroswap: ["router", "factory", "usdc"],
  blend: ["poolFactory", "backstop", "backstopToken", "blnd", "usdc"],
};

/** Every contract in use, whatever its key: a new one has to be listed or named above. */
function inUse(): string[] {
  const record = JSON.parse(read("deployments/testnet.json")) as Record<string, unknown>;
  const markets = record.markets as Record<string, Record<string, unknown>>;
  const rest = Object.entries(record).filter(([key]) => key !== "superseded" && key !== "markets");
  const pools = Object.entries(markets).map(([market, entries]) =>
    Object.entries(entries).filter(([key]) => !NOT_OURS[market]?.includes(key)),
  );
  return ids(JSON.stringify([rest, pools]));
}

const row = ({ name, id, wasm, new: isNew }: Contract) =>
  `| ${name} | \`${id}\` | ${wasm === null ? "not recorded" : `\`${wasm.slice(0, 8)}\``} | ${isNew ? "new" : "kept"} |`;

describe("CHANGELOG.md", () => {
  it("lists in its newest block exactly the contracts of deployments/testnet.json", () => {
    expect(ids(blocks[0])).toEqual(inUse());
  });

  it("names no contract that the history does not have", () => {
    const known = new Set(deployments.flatMap(({ contracts }) => contracts.map(({ id }) => id)));
    expect(ids(changelog).filter((id) => !known.has(id))).toEqual([]);
  });

  it("has one block for each deployment, newest first", () => {
    expect(blocks.map((block) => block.split(" ")[0])).toEqual(deployments.map(({ name }) => name).reverse());
  });

  it.each(deployments)("$name has the date, the commit and the contracts of its record", ({ name, commit, committed, contracts }) => {
    const block = blocks.find((text) => text.startsWith(`${name} `)) ?? "";
    expect(block.startsWith(`${name} (${committed})`)).toBe(true);
    expect(block).toContain(`Recorded in \`${commit}\`.`);
    expect(block.split("\n").filter((line) => ids(line).length > 0)).toEqual(contracts.map(row));
  });
});
