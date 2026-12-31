/**
 * Reads the issue in which somebody from outside filed a review, and the
 * comments in which they confirm an answer. The text is somebody else's: it is
 * cut into parts and kept, and nothing in it is followed or run. What cannot be
 * read is an error that says which part, never a guess. Pure.
 */
import type { Comment } from "./github-issue.ts";

export interface WrittenFinding {
  /** As the reviewer wrote it, without the number in front. */
  title: string;
  /** Their severity and what the attacker needs, whole. */
  severity: string;
  where: string;
}

/** What the issue says, each part in the reviewer's words. */
export interface WrittenReview {
  /** The commit read, and any other that the same line names, as written. */
  commits: string[];
  commitText: string;
  /** What was read, what was run, or both. "" for the one that is not there. */
  read: string;
  ran: string;
  notCovered: string;
  time: string;
  /** "" when it does not say. */
  tools: string;
  relation: string;
  paid: boolean;
  paidText: string;
  /** How they agree to be named. */
  name: string;
  findings: WrittenFinding[];
}

const SECTIONS = ["scope", "about me", "findings"] as const;
type Section = (typeof SECTIONS)[number];

interface Line {
  text: string;
  /** Inside a fence of code, where nothing is a heading or a label. */
  code: boolean;
}

function linesOf(body: string): Line[] {
  let fence: string | null = null;
  return body.replaceAll("\r", "").split("\n").map((text) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(text)?.[1];
    if (fence === null) {
      if (mark !== undefined) fence = mark;
      return { text, code: mark !== undefined };
    }
    if (mark !== undefined && mark[0] === fence[0] && mark.length >= fence.length && text.trim() === mark) fence = null;
    return { text, code: true };
  });
}

const plain = (text: string) => text.replace(/[*_:]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

function headingOf({ text, code }: Line): { level: number; text: string } | null {
  const found = code ? null : /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(text);
  return found && { level: found[1].length, text: found[2] };
}

/** The section a line opens: a heading of any level, or a line in bold, with its name. */
function opens(line: Line): Section | null {
  const name = headingOf(line)?.text ?? (line.code ? undefined : /^\s*\*\*([^*]+)\*\*:?\s*$/.exec(line.text)?.[1]);
  return (name !== undefined && SECTIONS.find((section) => section === plain(name))) || null;
}

/** Each section goes on until the next one, or until another heading of the first two levels. */
function sectionsOf(lines: Line[], problems: string[]): Record<Section, Line[] | null> {
  const found: Record<Section, Line[] | null> = { scope: null, "about me": null, findings: null };
  let current: Line[] | null = null;
  for (const line of lines) {
    const section = opens(line);
    if (section !== null) {
      if (found[section] !== null) problems.push(`it has two sections called "${section}"`);
      current = found[section] = [];
    } else if ((headingOf(line)?.level ?? 6) <= 2) current = null;
    else current?.push(line);
  }
  return found;
}

/** The bullets with a label in bold, and what follows each until the next one. */
function labelled(lines: Line[]): { label: string; value: string }[] {
  const items: { label: string; value: string[] }[] = [];
  for (const line of lines) {
    const found = line.code ? null : /^ {0,3}[-*+]\s+\*\*(.+?)\*\*\s*:?\s*(.*)$/.exec(line.text);
    if (found) items.push({ label: plain(found[1]), value: [found[2]] });
    else items.at(-1)?.value.push(line.text);
  }
  return items.map(({ label, value }) => ({ label, value: value.join("\n").trim() }));
}

/** A place that the guide left to be filled in, or nothing at all. */
const isBlank = (value: string) => /^(<[^>]*>|\.\.\.|…|[-_.\s]*)$/.test(value);
/** What a page would not show to somebody who reads it. */
const HIDDEN = /<!--|[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;

/** Reads the values by the start of their label. Asking twice for one that is there twice is a problem and not a choice. */
function reader(lines: Line[] | null, problems: string[], of = "") {
  const items = labelled(lines ?? []);
  return (start: string): string => {
    const found = items.filter(({ label }) => label.startsWith(start));
    if (found.length > 1) problems.push(`${of}"${start}" is there ${found.length} times`);
    const value = found[0]?.value ?? "";
    if (HIDDEN.test(value)) problems.push(`${of}"${start}" holds text that a page would hide`);
    return isBlank(value) ? "" : value;
  };
}

/** Hashes in code, or forty digits anywhere. */
const commitsIn = (text: string) => [...new Set([...text.matchAll(/`([0-9a-f]{7,40})`|\b([0-9a-f]{40})\b/g)].map(([, short, whole]) => short ?? whole))];

function findingsOf(lines: Line[] | null, problems: string[]): WrittenFinding[] {
  if (lines === null) {
    problems.push(`it has no section "Findings"`);
    return [];
  }
  const parts: { heading: string; lines: Line[] }[] = [];
  const before: string[] = [];
  for (const line of lines) {
    const heading = headingOf(line);
    if (heading?.level === 3) parts.push({ heading: heading.text, lines: [] });
    else if (parts.length > 0) parts.at(-1)!.lines.push(line);
    else before.push(line.text);
  }
  if (parts.length === 0 && !/^\W*(none|no findings|nothing found)\W*$/i.test(before.join(" "))) problems.push(`"Findings" has no heading of the third level, and does not say "none"`);
  return parts.map(({ heading, lines: own }, at) => {
    const [, number, title] = /^(?:(?:finding\s+)?(\d+)[.):]\s+)?(.*)$/i.exec(heading)!;
    const name = `finding ${at + 1}: `;
    if (number !== undefined && Number(number) !== at + 1) problems.push(`${name}it is numbered ${number}`);
    if (isBlank(title)) problems.push(`${name}it has no title`);
    if (HIDDEN.test(title)) problems.push(`${name}its title holds text that a page would hide`);
    const read = reader(own, problems, name);
    const [severity, where] = [read("severity"), read("where")];
    if (severity === "") problems.push(`${name}it has no severity`);
    if (where === "") problems.push(`${name}it does not say where`);
    return { title, severity, where };
  });
}

/** Throws with everything that is missing or cannot be read. */
export function parseReview(url: string, body: string): WrittenReview {
  const problems: string[] = [];
  const sections = sectionsOf(linesOf(body), problems);
  const scope = reader(sections.scope, problems);
  const about = reader(sections["about me"], problems);

  const commitText = scope("commit read");
  const commits = commitsIn(commitText);
  if (commits.length === 0) problems.push("it does not name the commit read");
  const [read, ran, notCovered] = [scope("what i read"), scope("what i ran"), scope("what i did not cover")];
  if (read === "" && ran === "") problems.push("it does not say what was read or run");
  if (notCovered === "") problems.push("it does not say what was not covered");
  const time = scope("time spent");
  if (time === "") problems.push("it does not say how long it took");
  const relation = about("relation to the author");
  if (relation === "") problems.push("it does not state the relation to the author");
  const paidText = about("paid for this review");
  const paid = /^(yes|no)(?![\p{L}\p{N}])/iu.exec(paidText)?.[1].toLowerCase();
  if (paid === undefined) problems.push("it does not say, with yes or no, whether they were paid");
  const name = about("i agree to be named");
  if (name === "" || /^(no|none|not|anonymous|i do not|i don't)(?![\p{L}\p{N}])/iu.test(name)) problems.push("it does not agree to be named, and how");
  const findings = findingsOf(sections.findings, problems);
  const tools = scope("tools used");

  if (problems.length > 0) throw new Error(`${url} cannot be recorded: ${problems.join("; ")}`);
  return { commits, commitText, read, ran, notCovered, time, tools, relation, paid: paid === "yes", paidText, name, findings };
}

export interface Confirmation {
  /** Of a finding, such as R1-2. */
  id: string;
  comment: string;
  at: string;
}

const ID = /\bR\d+-\d+\b/gi;
/** The only words that may stand beside the ids and "confirmed". Any other could change what the line says. */
const NEUTRAL = /\b(?:confirmed|and|is|are|fixed|thanks|thank you)\b/gi;

/**
 * The findings that the author of the issue confirms: those whose id is in a
 * line of a comment of theirs with the word "confirmed" and nothing else but
 * punctuation and the words of NEUTRAL. Quotes and code are not read. A line
 * with both and anything else confirms nothing and is returned in `unclear`.
 */
export function confirmations(author: string, comments: readonly Comment[]): { confirmed: Confirmation[]; unclear: string[] } {
  const confirmed: Confirmation[] = [];
  const unclear: string[] = [];
  for (const { login, body, url, createdAt } of comments) {
    if (login.toLowerCase() !== author.toLowerCase()) continue;
    for (const { text, code } of linesOf(body)) {
      if (code || /^\s*>/.test(text) || !/\bconfirmed\b/i.test(text)) continue;
      const ids = [...new Set((text.match(ID) ?? []).map((id) => id.toUpperCase()))];
      if (ids.length === 0) continue;
      const rest = text.replace(ID, "").replace(NEUTRAL, "");
      if (/[^\s*_:;.,!"'“”`()&\-–—]/.test(rest)) unclear.push(`${url} has ${ids.join(", ")} and "confirmed" among other words, and confirms nothing: "${text.trim()}"`);
      else confirmed.push(...ids.map((id) => ({ id, comment: url, at: createdAt })));
    }
  }
  return { confirmed, unclear };
}
