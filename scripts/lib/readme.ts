/**
 * The parts of `pnpm readme:figures` that need no file or process: writing a page
 * from its template, filling marked figures in a page, checking its links and
 * counting declared tests.
 */

const FIGURE = /<!-- figure:([a-z-]+) -->([\s\S]*?)<!-- \/figure -->/g;

/** Replaces what stands between each pair of markers. An unknown name is an error. */
export function fill(page: string, figures: Record<string, string>): string {
  const opened = page.match(/<!-- figure:/g)?.length ?? 0;
  const closed = page.match(/<!-- \/figure -->/g)?.length ?? 0;
  const pairs = page.match(FIGURE)?.length ?? 0;
  if (opened !== pairs || closed !== pairs) throw new Error("a figure marker is not closed");
  return page.replace(FIGURE, (_, name: string) => {
    if (!Object.hasOwn(figures, name)) throw new Error(`no figure is called "${name}"`);
    return `<!-- figure:${name} -->${figures[name]}<!-- /figure -->`;
  });
}

/** A figure's place in a template: `{{claims}}`. */
const PLACE = /\{\{([a-z-]+)\}\}/g;

/** The page that a template gives, with nothing left to show where its figures are. An unknown name is an error. */
export function render(template: string, figures: Record<string, string>): string {
  if (/\{\{|\}\}/.test(template.replace(PLACE, ""))) throw new Error("the template has a figure without a name");
  return template.replace(PLACE, (_, name: string) => {
    if (!Object.hasOwn(figures, name)) throw new Error(`no figure is called "${name}"`);
    return figures[name];
  });
}

/** A figure of a page: what stands there, and what its source gives. */
export interface Shown {
  name: string;
  shown: string;
  right: string;
}

/**
 * What `page` shows in each place of the template, up to where its text stops
 * being the template's. `render` says whether the page is right; this says which
 * figure is not.
 */
export function shownFigures(template: string, page: string, figures: Record<string, string>): Shown[] {
  // Text and names take turns: the names are at the odd places.
  const parts = template.split(PLACE);
  if (!page.startsWith(parts[0])) return [];
  const found: Shown[] = [];
  let from = parts[0].length;
  for (let at = 1; at < parts.length; at += 2) {
    const [name, next] = [parts[at], parts[at + 1]];
    const right = figures[name] ?? "";
    const end = page.startsWith(right + next, from) ? from + right.length : page.indexOf(next, from);
    if (end < 0) break;
    found.push({ name, shown: page.slice(from, end), right });
    from = end + next.length;
  }
  return found;
}

/** Where `page` first stops being `right`, in words. Null when they are the same, byte for byte. */
export function firstDifference(page: string, right: string): string | null {
  if (page === right) return null;
  let at = 0;
  while (page[at] === right[at]) at += 1;
  const line = page.slice(0, at).split("\n").length;
  /** Some of the line around that place. */
  const around = (text: string) => {
    const start = Math.max(text.lastIndexOf("\n", at - 1) + 1, at - 30);
    const end = text.indexOf("\n", at);
    return `"${text.slice(start, Math.min(end < 0 ? text.length : end, at + 30))}"`;
  };
  return `line ${line} has ${around(page)}, and the template gives ${around(right)}`;
}

const withoutCode = (page: string) => page.replace(/^```[\s\S]*?^```/gm, "");

/** GitHub's anchor for a heading. Enough for headings of plain words. */
export function anchor(heading: string): string {
  return heading
    .replace(/<!--.*?-->/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

export function anchors(page: string): Set<string> {
  const seen = new Map<string, number>();
  const all = new Set<string>();
  for (const [, heading] of withoutCode(page).matchAll(/^#{1,6} (.+)$/gm)) {
    const base = anchor(heading);
    const times = seen.get(base) ?? 0;
    seen.set(base, times + 1);
    all.add(times === 0 ? base : `${base}-${times}`);
  }
  return all;
}

/** Targets of links and images that are not web addresses. */
export function relativeLinks(page: string): string[] {
  return [...withoutCode(page).matchAll(/\]\(([^)\s]+)\)|\b(?:src|href)="([^"]+)"/g)]
    .map((match) => match[1] ?? match[2])
    .filter((target) => !/^[a-z]+:/i.test(target));
}

/** Tests written in a source file. A table of cases counts once. */
export function declaredTests(source: string, language: "ts" | "rust"): number {
  const pattern = language === "rust" ? /^\s*#\[test\]/gm : /^\s*(?:it|test)(?:\.[a-z]+)*\s*[(`]/gim;
  return source.match(pattern)?.length ?? 0;
}

/** Tests that passed, from the summary of scripts/check-contracts.sh. */
export function contractTests(output: string): number {
  const crates = new Map<string, number>();
  for (const [, crate, passed] of output.matchAll(/^([a-z-]+): ok, (\d+) tests passed/gm)) {
    crates.set(crate, Number(passed));
  }
  if (crates.size === 0) throw new Error("the contract tests printed no summary");
  return [...crates.values()].reduce((sum, count) => sum + count, 0);
}

export const millions = (dollars: number) => `$${(dollars / 1e6).toFixed(1)} million`;
export const grouped = (value: number) => value.toLocaleString("en-US");

/** 2026-12-24 to "24 December 2026". */
export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
