// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { fill, pickLocale } from "@/lib/i18n";
import { COPY } from "@/lib/i18n/load";

/** Words of the machinery. A visitor of the first screens never has to learn them. */
const FORBIDDEN = /\b(vaults?|collateral|mint(s|ed|ing)?|redeem(s|ed|ing)?|close line|oracles?|ltv)\b|bóveda|colateral|acuña|canje|línea de cierre|oráculo/i;
/** A figure of money or a share written by hand instead of coming from the client. */
const MONEY = /[$€]\s*\d|\d\s*(\$|%|usd|d[oó]lares|dollars|bonos|bonds)/i;

const FILES = [...readdirSync("app/first").filter((name) => /\.tsx?$/.test(name) && !name.includes(".test.")).map((name) => join("app/first", name)), "app/ui/frame.tsx"];

/** The sentences a person can see or hear in a component: its text, its labels and any literal with a space among its values. */
function visibleStrings(path: string): string[] {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const spoken = ["aria-label", "title", "alt", "placeholder", "label"];
  const visit = (node: ts.Node, inLabel: boolean) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isJsxText(node) && node.text.trim() !== "") found.push(node.text.trim());
    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText();
      if (!spoken.includes(name)) {
        // Styles, ids and addresses are not text, but what is inside `children`-like expressions is.
        if (["className", "href", "testId", "data-testid", "look", "gap", "size", "figure", "rel", "target", "d", "transform"].includes(name)) return;
      } else inLabel = true;
    }
    if (inLabel && ts.isStringLiteral(node)) found.push(node.text);
    ts.forEachChild(node, (child) => visit(child, inLabel));
  };
  visit(source, false);
  return found;
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value !== null && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
}

describe("the words of the first screens", () => {
  it.each(FILES)("%s writes no text of its own", (path) => {
    expect(visibleStrings(path).filter((text) => /\p{L}{2}/u.test(text) && text !== "Potosí")).toEqual([]);
    expect(visibleStrings(path).filter((text) => MONEY.test(text) || FORBIDDEN.test(text))).toEqual([]);
  });

  it.each(["es", "en", "pt"] as const)("%s has no machinery and no figure written by hand", (locale) => {
    const all = strings(COPY[locale]);
    expect(all.length).toBeGreaterThan(150);
    expect(all.filter((text) => FORBIDDEN.test(text))).toEqual([]);
    expect(all.filter((text) => MONEY.test(text))).toEqual([]);
  });

  it.each(["es", "en", "pt"] as const)("%s names PTSI twice on the first screens: beside the dollars of the account, and on their receipt", (locale) => {
    const { enter, start, bonds, loan, adjust, money, send, receive, settings, movements, amount, pending, account, operations, instead, move, get, receipt, giveBack, free, refused, errors, header, footer, common } = COPY[locale];
    const all = strings({ enter, start, bonds, loan, adjust, money, send, receive, settings, movements, yield: COPY[locale].yield, amount, pending, account, operations, instead, move, get, receipt, giveBack, free, refused, errors, header, footer, common });
    expect(all.join(" ").match(/PTSI/g)).toHaveLength(2);
    expect(money.ticker).toBe("PTSI");
    expect(strings(receipt).join(" ")).toContain("PTSI");
  });

  it("asks every language for the same figures", () => {
    const names = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    expect(strings(COPY.en).map(names)).toEqual(strings(COPY.es).map(names));
    expect(strings(COPY.pt).map(names)).toEqual(strings(COPY.es).map(names));
  });

  it("takes the rules of the contracts that are live, and types none of them", () => {
    for (const path of [...FILES, "lib/potosi/limit-use.ts"]) expect(readFileSync(path, "utf8")).not.toContain("DEFAULT_PARAMS");
    for (const locale of ["es", "en", "pt"] as const) {
      const { wholeDays, ...common } = COPY[locale].common;
      // The day of Auto-protect's own limit is a calendar day that the visitor sets, not the contracts' delay.
      const { hints, ...helper } = COPY[locale].helper;
      expect(hints.perDay).not.toMatch(/\{|\d/);
      expect(strings({ ...COPY[locale], common, helper: { ...helper, hints: { ...hints, perDay: "" } } }).filter((text) => text.includes(wholeDays.one))).toEqual([]);
      const { enter, account, get } = COPY[locale];
      for (const text of [enter.questions.risk.text, account.limit.states.calm, account.limit.states.near, account.limit.states.over, get.near]) expect(text).toContain("{delay}");
    }
  });

  it("would notice them", () => {
    expect("Dollars from the vault").toMatch(FORBIDDEN);
    expect("Bonos en la bóveda").toMatch(FORBIDDEN);
    expect("Sacar 300 dólares").toMatch(MONEY);
    expect("Tope $900,00").toMatch(MONEY);
  });
});

describe("the language", () => {
  it.each([
    [undefined, "es-AR,es;q=0.9,en;q=0.8", "es"],
    [undefined, "en-US,en;q=0.9,es;q=0.8", "en"],
    [undefined, "pt-BR,es;q=0.6,en;q=0.7", "pt"],
    [undefined, "pt-BR,pt;q=0.9,en;q=0.8", "pt"],
    [undefined, "de", "en"],
    [undefined, null, "en"],
    ["es", "en-US", "es"],
    ["xx", "es", "es"],
  ])("cookie %s and header %s", (cookie, header, locale) => expect(pickLocale(cookie, header)).toBe(locale));

  it("fills in figures and leaves unknown names alone", () => {
    expect(fill("{a} de {b}", { a: 1 })).toBe("1 de {b}");
  });
});
