/** The commands behind scripts/freshness.ts. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { DEFAULT_PARAMS, HOUR, LIVE_PARAMS } from "../../lib/potosi/params.ts";
import { readHistory } from "./accrual-main.ts";
import { analyseFreshness, packDay, percent, unpackDay, type Freshness, type ReadingsDay } from "./freshness.ts";
import { renderFreshness } from "./freshness-report.ts";
import { byDay, MARKET, page, readUpdate, readUpdates } from "./freshness-source.ts";

const DOCS = new URL("../../docs/", import.meta.url);
const OFFICIAL = new URL("evidence/accrual-history.json", DOCS);
const READINGS = new URL("evidence/market-readings.json", DOCS);
const REPORT = new URL("freshness.md", DOCS);
/** Days read again from mainnet by a plain run. */
const SAMPLE = 10;

interface ReadingsFile {
  capturedAt: string;
  days: ReadingsDay[];
}

/** One line per day, so that a change is readable in a diff. */
export function writeReadings({ capturedAt, days }: ReadingsFile): string {
  const about =
    "Every update of USTRY's price in the market feed on Stellar mainnet, one line per UTC day: Horizon's paging token of the first update, " +
    "the time it is of, and then for each update the seconds until the ledger that stored it and the change of the price with 7 decimals. " +
    "Updates are 300 seconds apart; 2^ in front means 600, and - means no price for the bond. Written by pnpm freshness --update.";
  const head = JSON.stringify({ about, capturedAt, source: MARKET }, null, 2);
  return `${head.slice(0, -2)},\n  "days": [\n${days.map((day) => `    ${JSON.stringify(packDay(day))}`).join(",\n")}\n  ]\n}\n`;
}

export function parseReadings(text: string): ReadingsFile {
  const { capturedAt, days } = JSON.parse(text) as { capturedAt: string; days: [string, number, string][] };
  return { capturedAt, days: days.map(unpackDay) };
}

const official = () => readHistory(readFileSync(OFFICIAL, "utf8")).points;

function analyse(file: ReadingsFile): Freshness {
  return analyseFreshness(official(), file.days.flatMap(({ readings }) => readings), DEFAULT_PARAMS);
}

/** The table from the committed readings, and whether the page and the contracts' default still agree with it. No network. */
export function recheckFreshness(): { freshness: Freshness; problems: string[] } {
  const text = readFileSync(READINGS, "utf8");
  const file = parseReadings(text);
  const freshness = analyse(file);
  const problems: string[] = [];
  if (writeReadings(file) !== text) problems.push("market-readings.json was edited by hand");
  if (freshness.chosen !== DEFAULT_PARAMS.oracleMaxAgeSecs) {
    problems.push(`the shortest limit that reaches the target is ${(freshness.chosen ?? 0) / HOUR} h, and the default is ${DEFAULT_PARAMS.oracleMaxAgeSecs / HOUR} h`);
  }
  if (readFileSync(REPORT, "utf8") !== renderFreshness(freshness, official().length, file.capturedAt)) {
    problems.push("docs/freshness.md does not match the readings");
  }
  return { freshness, problems };
}

/** What the default limit gives, for a line of text. */
export const chosenShare = (f: Freshness): string => shareAt(f, DEFAULT_PARAMS.oracleMaxAgeSecs);

function shareAt(f: Freshness, limitSecs: number): string {
  const result = f.results.find((one) => one.limitSecs === limitSecs)!;
  return percent(result.works.secs, f.to - f.from);
}

/** For the front page: the limit on testnet and the one of the next release. */
export function freshnessFigures(): Record<string, string> {
  const freshness = analyse(parseReadings(readFileSync(READINGS, "utf8")));
  return {
    "freshness-now": shareAt(freshness, LIVE_PARAMS.oracleMaxAgeSecs),
    "freshness-next": shareAt(freshness, DEFAULT_PARAMS.oracleMaxAgeSecs),
    "freshness-next-age": `${DEFAULT_PARAMS.oracleMaxAgeSecs / HOUR} hours`,
  };
}

function printSummary(f: Freshness): void {
  const total = f.to - f.from;
  console.log(`history    ${f.updates} market updates, ${new Date(f.from * 1000).toISOString()} to ${new Date(f.to * 1000).toISOString()}`);
  for (const { limitSecs, both, works } of f.results) {
    console.log(`${`${limitSecs / HOUR} h`.padEnd(10)} both recent ${percent(both.secs, total).padStart(8)}, and within the band ${percent(works.secs, total).padStart(8)}`);
  }
  console.log(`limit      ${DEFAULT_PARAMS.oracleMaxAgeSecs / HOUR} h, available ${chosenShare(f)} of the time`);
}

/** Reads some days again and compares them with the committed ones. */
async function checkSource(file: ReadingsFile): Promise<string[]> {
  const picked = Array.from({ length: SAMPLE }, (_, i) => file.days[Math.floor((i * (file.days.length - 1)) / (SAMPLE - 1))]);
  const problems: string[] = [];
  let compared = 0;
  for (const day of picked) {
    const operations = await page(String(BigInt(day.cursor) - 1n));
    const updates = operations.map(readUpdate).filter((update) => update !== null);
    const same = Math.min(updates.length, day.readings.length);
    if (same === 0 || updates[0].cursor !== day.cursor) problems.push(`mainnet has no update at ${day.cursor}`);
    for (let i = 0; i < same; i += 1) {
      const [a, b] = [updates[i], day.readings[i]];
      if (a.timestamp !== b.timestamp || a.writtenAt !== b.writtenAt || a.price !== b.price) {
        problems.push(`the update of ${new Date(b.timestamp * 1000).toISOString()} differs from mainnet`);
      }
      compared += 1;
    }
  }
  if (problems.length === 0) console.log(`mainnet    ${compared} updates of ${picked.length} days read again, all equal`);
  return problems;
}

/** Reads what is missing, or everything when there is no file, up to the last official value. */
async function update(): Promise<ReadingsFile> {
  const points = official();
  const until = points[points.length - 1].writtenAt;
  const known = existsSync(READINGS) ? parseReadings(readFileSync(READINGS, "utf8")).days : [];
  // The last day may be incomplete, so it is read again.
  const last = known.pop();
  // A paging token starts with the ledger, so this is where the first official value was stored.
  const cursor = last ? String(BigInt(last.cursor) - 1n) : String(BigInt(points[0].ledger - 5_000) << 32n);
  const updates = await readUpdates(cursor, until, (text) => console.log(`reading    ${text}`));
  return { capturedAt: new Date().toISOString(), days: [...known, ...byDay(updates)] };
}

export async function main(args: string[]): Promise<number> {
  const { values } = parseArgs({ args, options: { offline: { type: "boolean" }, update: { type: "boolean" } } });
  if (values.update) {
    const file = await update();
    writeFileSync(READINGS, writeReadings(file));
    writeFileSync(REPORT, renderFreshness(analyse(file), official().length, file.capturedAt));
    console.log("written    docs/evidence/market-readings.json and docs/freshness.md");
  }
  const { freshness, problems } = recheckFreshness();
  printSummary(freshness);
  if (!values.offline && !values.update) problems.push(...(await checkSource(parseReadings(readFileSync(READINGS, "utf8")))));
  for (const problem of problems) console.error(`PROBLEM    ${problem}`);
  if (problems.length === 0) console.log("OK");
  return problems.length === 0 ? 0 : 1;
}
