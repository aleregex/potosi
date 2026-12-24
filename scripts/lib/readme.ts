/**
 * The parts of `pnpm readme:figures` that need no file or process: filling
 * marked figures in a page, checking its links and counting declared tests.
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
