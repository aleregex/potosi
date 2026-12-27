/**
 * The property tests of the repository, read from their sources: tests that
 * check a statement on many random cases. The first sentence of the comment
 * above a test is what it states. `pnpm readme:figures` writes the table into
 * docs/verification.md.
 *
 * It fails on a file that uses random cases in a way it cannot read, so that a
 * new property test is either listed or noticed.
 */

export interface PropertyTest {
  file: string;
  name: string;
  states: string;
  cases: number;
  /** Left out of a normal run. */
  long: boolean;
}

const number = (text: string) => Number(text.replaceAll("_", ""));

/** The first sentence of a comment, on one line. */
function sentence(comment: string): string {
  const text = comment.replace(/^\s*(?:\/\/\/|\/\*\*|\*\/|\*)?\s?|\s*\*\/\s*$/gm, " ").replace(/\s+/g, " ").trim();
  return /^.*?\.(?=\s|$)/.exec(text)?.[0] ?? text;
}

/** From `at`, up to the line that closes what is open there: the first one indented the same that starts with `}`. */
function block(source: string, at: number): string {
  const line = source.slice(at).split("\n", 1)[0];
  if (/\}(\);)?$/.test(line)) return line;
  const indent = /[ ]*$/.exec(source.slice(0, at))![0];
  const end = source.indexOf(`\n${indent}}`, at);
  return source.slice(at, end < 0 ? undefined : end);
}

/** A Rust test: its comment, its attributes and its name. */
const RUST_TEST = /((?:^[ ]*\/\/\/.*\n)*)^[ ]*#\[test\]\n((?:^[ ]*#\[.*\]\n)*)[ ]*(fn (\w+))/gm;

export function rustProperties(file: string, text: string): PropertyTest[] {
  // So that every line follows a line break, the first one too.
  const source = `\n${text}`;
  const found: PropertyTest[] = [];
  // Helpers that take the number of cases, like `run(500)`.
  const runners = [...source.matchAll(/^fn (\w+)\(cases: u32\)/gm)].map(([, name]) => name);
  for (const match of source.matchAll(RUST_TEST)) {
    const [whole, comment, attributes, , name] = match;
    const at = match.index + whole.lastIndexOf("fn ");
    const body = block(source, at);
    const macro = source.lastIndexOf("\nproptest! {", at);
    const within = macro >= 0 && !source.slice(macro + 1, at).includes("\n}");
    const called = new RegExp(`\\b(?:${runners.join("|") || "(?!)"})\\(([\\d_]+)\\)`).exec(body)?.[1];
    const cases = within ? /with_cases\((\d[\d_]*)\)/.exec(source.slice(macro, at))?.[1] : (called ?? (body.includes("TestRunner::new") ? /\bcases: (\d[\d_]*)/.exec(body)?.[1] : undefined));
    if (cases === undefined && !within && !body.includes("TestRunner::new")) continue;
    if (cases === undefined) throw new Error(`${file}: ${name} does not say how many cases it runs`);
    found.push({ file, name, states: sentence(comment), cases: number(cases), long: attributes.includes("#[ignore") });
  }
  if (found.length === 0 && /\bproptest\b/.test(source)) throw new Error(`${file} uses proptest and no property test was found in it`);
  return found;
}

const TS_TEST = /((?:^[ ]*\/\*\*(?:(?!\*\/)[\s\S])*\*\/\n)?)^([ ]*)(?:it|test)\((["'`])((?:(?!\3).)*)\3/gm;

export function typescriptProperties(file: string, source: string): PropertyTest[] {
  const found: PropertyTest[] = [];
  for (const match of source.matchAll(TS_TEST)) {
    const [, comment, indent, , name] = match;
    const at = match.index + comment.length + indent.length;
    const body = block(source, at);
    if (!/\bprng\(/.test(body)) continue;
    const cases = /\bfor \(let \w+ = 0; \w+ < ([\d_]+);/.exec(body)?.[1];
    if (cases === undefined) throw new Error(`${file}: "${name}" does not say how many cases it runs`);
    found.push({ file, name, states: sentence(comment), cases: number(cases), long: false });
  }
  if (found.length === 0) throw new Error(`${file} uses prng and no property test was found in it`);
  return found;
}

/** The table, and an error if a test does not say what it states. */
export function propertyTable(tests: PropertyTest[]): string {
  const silent = tests.filter(({ states }) => !states);
  if (silent.length > 0) throw new Error(`no comment says what these property tests state: ${silent.map(({ file, name }) => `${file} ${name}`).join(", ")}`);
  const cell = (text: string) => text.replaceAll("|", "\\|");
  const rows = tests.map(({ file, name, states, cases, long }) => `| \`${file}\` | ${file.endsWith(".rs") ? `\`${name}\`` : cell(name)} | ${cell(states)} | ${cases.toLocaleString("en-US")}${long ? " (`--long`)" : ""} |`);
  return `\n\n| File | Test | What it states | Cases |\n|---|---|---|---:|\n${rows.join("\n")}\n\n`;
}
