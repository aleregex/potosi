/** The commands behind scripts/accrual-history.ts. */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { DEFAULT_PARAMS, HOUR } from "../../lib/potosi/params.ts";
import { analyse, FEED_DECIMALS, figures, MILLI, type Analysis } from "./accrual.ts";
import { renderChart } from "./accrual-chart.ts";
import { renderReport } from "./accrual-report.ts";
import { latestValue, liveValues, rereadHistory, SOURCE, walkHistory, type History } from "./accrual-source.ts";

const DOCS = new URL("../../docs/", import.meta.url);
const HISTORY = new URL("evidence/accrual-history.json", DOCS);
const CHART = new URL("evidence/accrual-history.svg", DOCS);
const REPORT = new URL("accrual.md", DOCS);
/** The feed writes about every 12 hours. Past this it has stopped. */
const FEED_SILENT_SECS = 36 * HOUR;

interface HistoryFile extends History {
  capturedAt: string;
}

const dollars = (value: bigint) => (Number(value) / 10 ** FEED_DECIMALS).toFixed(FEED_DECIMALS);
const iso = (secs: number) => new Date(secs * 1000).toISOString();

/** One point per line, so that a change is readable in a diff. */
export function writeHistory(file: HistoryFile): string {
  const lines = file.points.map(
    (p) =>
      `    ${JSON.stringify({ time: iso(p.timestamp), timestamp: p.timestamp, value: String(p.value), writtenAt: p.writtenAt, ledger: p.ledger })}`,
  );
  const head = JSON.stringify(
    {
      about:
        "Official values of USTRY as stored on Stellar mainnet. value has 8 decimals. ledger is the archived ledger the value was read from. Written by pnpm accrual --update.",
      capturedAt: file.capturedAt,
      decimals: FEED_DECIMALS,
      source: SOURCE,
      ledgers: file.ledgers,
    },
    null,
    2,
  );
  return `${head.slice(0, -2)},\n  "points": [\n${lines.join(",\n")}\n  ]\n}\n`;
}

export function readHistory(text: string): HistoryFile {
  const raw = JSON.parse(text) as {
    capturedAt: string;
    ledgers: number[];
    points: { timestamp: number; value: string; writtenAt: number; ledger: number }[];
  };
  return {
    capturedAt: raw.capturedAt,
    ledgers: raw.ledgers,
    points: raw.points.map(({ timestamp, value, writtenAt, ledger }) => ({
      timestamp,
      value: BigInt(value),
      writtenAt,
      ledger,
    })),
  };
}

function printSummary(a: Analysis): void {
  const { single, weekend, every } = a;
  const above = (milli?: number) => `${((milli ?? 0) / MILLI).toFixed(3)} bps`;
  console.log(`history    ${a.points.length} official values, ${iso(a.points[0].timestamp)} to ${iso(a.points[a.points.length - 1].timestamp)}`);
  console.log(`real rate  ${(a.rate / 1e7).toFixed(7)} per day; the contract uses ${(Number(DEFAULT_PARAMS.accrualRatePerDay) / 1e7).toFixed(7)}`);
  console.log(`overshoot  ${single.overshoots} of ${single.count} updates, at most ${above(single.worst?.error)}`);
  console.log(`after 72 h ${weekend.overshoots} of ${weekend.count}, at most ${above(weekend.worst?.error)}`);
  console.log(`any length at most ${above(every.worst?.error)}`);
}

function checkFiles(file: HistoryFile, a: Analysis): string[] {
  const problems: string[] = [];
  if (readFileSync(HISTORY, "utf8") !== writeHistory(file)) problems.push("accrual-history.json was edited by hand");
  if (readFileSync(CHART, "utf8") !== renderChart(a)) problems.push("accrual-history.svg does not match the history");
  if (readFileSync(REPORT, "utf8") !== renderReport(a, file.capturedAt, file.ledgers.length)) {
    problems.push("docs/accrual.md does not match the history");
  }
  return problems;
}

/** The rule over the committed history, and whether the chart and docs/accrual.md still say the same. No network. */
export function recheckHistory(): { analysis: Analysis; problems: string[] } {
  const file = readHistory(readFileSync(HISTORY, "utf8"));
  const analysis = analyse(file.points);
  return { analysis, problems: checkFiles(file, analysis) };
}

function checkExpected(a: Analysis, expected: string[]): string[] {
  const known = figures(a);
  return expected.flatMap((text) => {
    const [name, wanted] = text.split("=");
    if (!(name in known) || wanted === undefined) {
      throw new Error(`--expect ${text}: use name=value with one of ${Object.keys(known).join(", ")}`);
    }
    return known[name] === wanted ? [] : [`${name}: expected ${wanted}, computed ${known[name]}`];
  });
}

async function checkSource(file: HistoryFile): Promise<string[]> {
  console.log(`reading    ${file.ledgers.length} ledgers from the public archive`);
  const again = await rereadHistory(file.ledgers);
  const problems: string[] = [];
  if (writeHistory({ ...again, capturedAt: file.capturedAt }) !== writeHistory(file)) {
    problems.push("the committed history differs from the public archive");
  } else {
    console.log("archive    the committed history matches it");
  }
  const { values } = await liveValues();
  const committed = new Map(file.points.map((p) => [p.timestamp, p.value]));
  const last = file.points[file.points.length - 1].timestamp;
  const newer = values.filter((p) => p.timestamp > last).length;
  if (values.some((p) => p.timestamp <= last && committed.get(p.timestamp) !== p.value)) {
    problems.push("the committed history differs from what the feed holds now");
  }
  console.log(`feed now   ${newer} newer value(s) than the committed history${newer ? ": run --update to add them" : ""}`);
  return problems;
}

async function printLatest(): Promise<string[]> {
  const { timestamp, value } = await latestValue();
  const age = Math.floor(Date.now() / 1000) - timestamp;
  console.log(`USTRY      ${dollars(value)} dollars, official value of ${iso(timestamp)} (${(age / HOUR).toFixed(1)} h old)`);
  return value > 0n && age <= FEED_SILENT_SECS ? [] : [`no value in the last ${FEED_SILENT_SECS / HOUR} h`];
}

export async function main(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      offline: { type: "boolean" },
      latest: { type: "boolean" },
      update: { type: "boolean" },
      expect: { type: "string", multiple: true },
    },
  });
  if ([values.offline, values.latest, values.update].filter(Boolean).length > 1) {
    throw new Error("use only one of --offline, --latest and --update");
  }
  if (values.expect && !values.offline) throw new Error("--expect needs --offline");

  let problems: string[];
  if (values.latest) {
    problems = await printLatest();
  } else if (values.update) {
    const history = await walkHistory((text) => console.log(`  ${text}`));
    const file = { ...history, capturedAt: new Date().toISOString() };
    const a = analyse(file.points);
    writeFileSync(HISTORY, writeHistory(file));
    writeFileSync(CHART, renderChart(a));
    writeFileSync(REPORT, renderReport(a, file.capturedAt, file.ledgers.length));
    printSummary(a);
    problems = [];
  } else {
    const file = readHistory(readFileSync(HISTORY, "utf8"));
    const a = analyse(file.points);
    printSummary(a);
    problems = [...checkFiles(file, a), ...checkExpected(a, values.expect ?? [])];
    if (!values.offline) problems.push(...(await checkSource(file)));
  }
  for (const problem of problems) console.error(`MISMATCH   ${problem}`);
  if (problems.length === 0) console.log("OK");
  return problems.length === 0 ? 0 : 1;
}
