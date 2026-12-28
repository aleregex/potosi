/**
 * The pure parts of running the one-tap test against a deployed site: which
 * addresses are accepted, what the spec printed, and the record that
 * scripts/record-live-site-run.ts writes in docs/evidence/live-site-run.json.
 */
import { requireMode } from "./built-mode.ts";
import { reasonOf } from "./reason.ts";

export const USAGE = "pnpm record:site-run -- --site <https url> --local-processes-stopped-at <ISO time> [--times <n>]";

/** The address of a deployed site, without a path. Only https: a local build has its own commands. */
export function siteOf(value: string): string {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol !== "https:" || url.pathname !== "/" || url.search !== "" || url.hash !== "" || url.username !== "" || url.password !== "") {
    throw new Error(`not the https address of a site: "${value}" (like https://example.org, with no path)`);
  }
  return url.origin;
}

/** Fails unless the site answers and says it was built in testnet mode. */
export async function requireTestnetSite(url: string): Promise<void> {
  try {
    await requireMode(url, "testnet");
  } catch (error) {
    throw new Error(`E2E_SITE ${url} cannot be tested: it did not answer with a page that declares testnet mode (data-potosi-mode="testnet")`, {
      cause: reasonOf(error),
    });
  }
}

export interface Options {
  site: string;
  localProcessesStoppedAt: string;
  times: number;
}

export function optionsOf(given: { site?: string; "local-processes-stopped-at"?: string; times?: string }, now: Date): Options {
  const { site, times = "1", "local-processes-stopped-at": stopped } = given;
  if (site === undefined || stopped === undefined) throw new Error(`usage: ${USAGE}`);
  // A time with its zone: without one it would mean the clock of whoever reads it.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(stopped) || Number.isNaN(Date.parse(stopped))) {
    throw new Error(`--local-processes-stopped-at must be an ISO time with its zone, like 2026-01-31T18:30:00Z, not "${stopped}"`);
  }
  if (Date.parse(stopped) > now.getTime()) throw new Error(`--local-processes-stopped-at is in the future: ${stopped}`);
  if (!/^[1-9]\d*$/.test(times)) throw new Error(`--times must be a whole number from 1, not "${times}"`);
  return { site: siteOf(site), localProcessesStoppedAt: stopped, times: Number(times) };
}

export interface OneTap {
  locale: "es" | "en";
  width: "desktop" | "phone";
  /** From the press to the refused attempt. */
  seconds: number;
  /** Seconds from the press to the end of each step. */
  marks: Record<string, number>;
  firstAnswerMs: number;
}

/** The lines tests/e2e/one-tap.spec.ts prints. */
export function oneTapsIn(output: string): OneTap[] {
  const line = /^\s*one tap (es|en) (desktop|phone): (\d+\.\d) s \(([^)]*)\); first answer in (\d+) ms\s*$/gm;
  return [...output.matchAll(line)].map(([, locale, width, seconds, marks, answer]) => ({
    locale: locale as OneTap["locale"],
    width: width as OneTap["width"],
    seconds: Number(seconds),
    marks: Object.fromEntries(
      marks.split(", ").map((mark) => {
        const at = mark.lastIndexOf(" ");
        return [mark.slice(0, at), Number(mark.slice(at + 1))];
      }),
    ),
    firstAnswerMs: Number(answer),
  }));
}

export interface Run {
  startedAt: string;
  endedAt: string;
  result: "passed" | "failed";
  oneTap: OneTap[];
}

/** Both languages at both widths. */
const PATHS = 4;

/** A run passes when the tests did and every path's time could be read: a record without them shows nothing. */
export function runOf(exitCode: number | null, output: string, startedAt: Date, endedAt: Date): Run {
  const oneTap = oneTapsIn(output);
  const paths = new Set(oneTap.map(({ locale, width }) => `${locale} ${width}`)).size;
  return { startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), result: exitCode === 0 && paths === PATHS ? "passed" : "failed", oneTap };
}

export interface SourceAge {
  standsFor: string;
  contractId: string;
  /** When the reading was made, and how old it was when looked at. null when the source has none. */
  readingAt: string | null;
  ageSecs: number | null;
}

/** The three stand-in price sources as testnet had them, or why they could not be read. */
export type Sources = { readAt: string; sources: SourceAge[] } | { error: string };

export function sourceAge({ standsFor, contractId }: { standsFor: string; contractId: string }, timestamp: number | null, now: number): SourceAge {
  return {
    standsFor,
    contractId,
    readingAt: timestamp === null ? null : new Date(timestamp * 1000).toISOString(),
    ageSecs: timestamp === null ? null : now - timestamp,
  };
}

export interface SiteRun {
  site: string;
  startedAt: string;
  endedAt: string;
  /** As the person who ran it said: the recorder cannot check it. */
  localProcessesStoppedAt: string;
  sourcesBefore: Sources;
  runs: Run[];
  sourcesAfter: Sources;
}

/** The record has no commit of the deployment: the site does not say which one it runs. */
export function siteRun({ site, localProcessesStoppedAt }: Options, before: Sources, runs: Run[], after: Sources, startedAt: Date, endedAt: Date): SiteRun {
  return { site, startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), localProcessesStoppedAt, sourcesBefore: before, runs, sourcesAfter: after };
}
