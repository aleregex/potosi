/**
 * Who may be listed in docs/evidence/builders.json: a public repository, not of
 * this repository's owner, that names the client package in a package.json and
 * imports it in a source file. Used by `pnpm builders:add` and `pnpm judge`.
 * The rules are pure; only `inspect` asks the network, with git alone.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NoAnswer } from "./claims.ts";
import { PACKAGE_NAME } from "./client-package.ts";

export const BUILDERS_FILE = "docs/evidence/builders.json";
export const NOT_STATED = "not stated";

export interface Builder {
  /** Name or handle, as stated. */
  name: string;
  /** The https address that git clones without signing in. */
  repository: string;
  /** The day it was added, YYYY-MM-DD. */
  date: string;
  /** What they built, as stated. */
  built: string;
  /** Their relation to the author, as stated. */
  relation: string;
  /** The commit that was checked. */
  commit: string;
  /** At that commit: the package.json that names the package and a source file that imports it. */
  manifest: string;
  file: string;
}

const FIELDS = ["name", "repository", "date", "built", "relation", "commit", "manifest", "file"] as const;

export const recordedBuilders = (count: number) => (count === 0 ? "no builder is recorded yet" : count === 1 ? "one builder is recorded" : `${count} builders are recorded`);

/** Host and path, without what two addresses of one repository may differ in. */
const identity = (url: string) => {
  const { host, pathname } = new URL(url);
  return `${host}${pathname.replace(/\/+$/, "").replace(/\.git$/, "")}`.toLowerCase();
};

/** Why an address cannot be a builder's, or null. */
export function urlProblem(url: string, own: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return `${url} is not an address`;
  }
  if (parsed.protocol !== "https:") return `${url} is not an https address`;
  if (parsed.username !== "" || parsed.password !== "" || parsed.search !== "" || parsed.hash !== "") return `${url} holds a name, a password or a query`;
  const owner = (address: string) => new URL(address).pathname.split("/")[1]?.toLowerCase();
  if (!parsed.pathname.split("/")[2]) return `${url} is not the address of a repository`;
  // The same name on another host is taken to be the same person.
  if (owner(url) === owner(own)) return `${url} belongs to ${owner(own)}, who owns this repository`;
  return null;
}

const escaped = PACKAGE_NAME.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const IMPORT = new RegExp(`(?:\\bfrom\\s*|\\bimport\\s*\\(?\\s*|\\brequire\\s*\\(\\s*)(["'])${escaped}(?:/[^"'\\n]*)?\\1`);

/** Whether a source file imports the package. An import that is commented out does not count. */
export const importsPackage = (source: string) => IMPORT.test(source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ""));

export function namesPackage(manifest: string): boolean {
  try {
    const found = JSON.parse(manifest) as Record<string, Record<string, unknown> | undefined>;
    return ["dependencies", "devDependencies", "peerDependencies"].some((kind) => found[kind]?.[PACKAGE_NAME] !== undefined);
  } catch {
    return false;
  }
}

const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|vue|svelte|astro)$/;
/** Code that somebody else wrote, or that a build wrote. */
const NOT_THEIRS = /(^|\/)(node_modules|vendor|dist|build|out|\.next)\//;

export interface Tree {
  files: string[];
  read(path: string): string;
}

/** Where a tree uses the package, or why it does not. `at` asks for two files in particular. */
export function usage(tree: Tree, at?: { manifest: string; file: string }): { manifest: string; file: string } {
  const own = tree.files.filter((path) => !NOT_THEIRS.test(path));
  const among = (wanted: string | undefined, paths: string[]) => (wanted === undefined ? paths : paths.filter((path) => path === wanted));
  const manifest = among(at?.manifest, own.filter((path) => /(^|\/)package\.json$/.test(path))).find((path) => namesPackage(tree.read(path)));
  if (manifest === undefined) throw new Error(at === undefined ? `no package.json lists ${PACKAGE_NAME} as a dependency` : `${at.manifest} does not list ${PACKAGE_NAME} as a dependency`);
  const file = among(at?.file, own.filter((path) => SOURCE.test(path))).find((path) => importsPackage(tree.read(path)));
  if (file === undefined) throw new Error(at === undefined ? `no source file imports ${PACKAGE_NAME}` : `${at.file} does not import ${PACKAGE_NAME}`);
  return { manifest, file };
}

/** git as somebody with no account: no settings, stored passwords or rewritten addresses of this machine. */
function git(home: string, args: string[], empty = [0]): string {
  // NODE_ENV means nothing to git: Next's types ask for it in every environment.
  const env = { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: home, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "" };
  const { status, stdout, stderr, error } = spawnSync("git", ["-c", "credential.helper=", ...args], { env, encoding: "utf8", timeout: 120_000, maxBuffer: 1 << 26 });
  if (error) throw new NoAnswer(`git: ${error.message}`);
  if (status !== null && empty.includes(status)) return stdout;
  const reason = stderr.trim().split("\n").at(-1) ?? "git failed";
  if (/could not resolve host|failed to connect|couldn't connect|timed out|SSL|returned error: (429|5\d\d)/i.test(stderr)) throw new NoAnswer(reason);
  throw new Error(reason);
}

/** The files of a commit that hold the package's name: the only ones that can list or import it. git grep exits 1 for none. */
const mentions = (home: string, dir: string, commit: string) =>
  git(home, ["-C", dir, "grep", "-z", "--name-only", "--full-name", "-F", "-e", PACKAGE_NAME, commit], [0, 1])
    .split("\0")
    .filter(Boolean)
    .map((found) => found.slice(commit.length + 1));

/** What the clone of `url` holds at its default branch and at `commit`. Nothing is checked out or run. */
export interface Cloned {
  head: string;
  tree(commit: string): Tree;
}

export function inspect<T>(url: string, look: (cloned: Cloned) => T): T {
  const temp = mkdtempSync(join(tmpdir(), "potosi-builder-"));
  try {
    const dir = join(temp, "clone");
    try {
      git(temp, ["ls-remote", "--exit-code", url, "HEAD"]);
    } catch (error) {
      if (error instanceof NoAnswer) throw error;
      throw new Error(`${url} cannot be read without signing in: ${(error as Error).message}`);
    }
    git(temp, ["clone", "--quiet", "--no-checkout", "--depth", "1", "--no-tags", url, dir]);
    const head = git(temp, ["-C", dir, "rev-parse", "HEAD"]).trim();
    return look({
      head,
      tree(commit) {
        if (commit !== head) git(temp, ["-C", dir, "fetch", "--quiet", "--depth", "1", "origin", commit]);
        return {
          files: mentions(temp, dir, commit),
          read: (path) => git(temp, ["-C", dir, "cat-file", "blob", `${commit}:${path}`]),
        };
      },
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export type Inspect = typeof inspect;

export interface Candidate {
  name: string;
  repository: string;
  date: string;
  built: string;
  relation: string;
}

/** The list with one more, or an error that says why not. */
export function addBuilder(candidate: Candidate, builders: readonly Builder[], own: string, look: Inspect = inspect): Builder[] {
  const problem = urlProblem(candidate.repository, own);
  if (problem !== null) throw new Error(problem);
  const before = builders.find(({ repository }) => identity(repository) === identity(candidate.repository));
  if (before !== undefined) throw new Error(`already recorded: ${before.repository}, for ${before.name}`);
  const found = look(candidate.repository, ({ head, tree }) => ({ commit: head, ...usage(tree(head)) }));
  return [...builders, { ...candidate, ...found }].sort((a, b) => a.date.localeCompare(b.date) || identity(a.repository).localeCompare(identity(b.repository)));
}

/** What is wrong with the file, without a network. */
export function builderProblems(list: unknown, own: string): string[] {
  if (!Array.isArray(list)) return [`${BUILDERS_FILE} is not a list`];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of (list as Record<string, unknown>[]).entries()) {
    const lacking = FIELDS.filter((field) => typeof entry?.[field] !== "string" || (entry[field] as string).trim() === "");
    if (lacking.length > 0) {
      problems.push(`entry ${index + 1} lacks ${lacking.join(", ")}`);
      continue;
    }
    const { name, repository, date, commit } = entry as unknown as Builder;
    const url = urlProblem(repository, own);
    if (url !== null) problems.push(`${name}: ${url}`);
    else if (seen.has(identity(repository))) problems.push(`${repository} is recorded twice`);
    else seen.add(identity(repository));
    if (!/^\d{4}-\d\d-\d\d$/.test(date)) problems.push(`${name}: ${date} is not a day`);
    if (!/^[0-9a-f]{40}$/.test(commit)) problems.push(`${name}: ${commit} is not a commit`);
  }
  return problems;
}

/** Each entry against its repository: at the recorded commit, and still so today. */
export function recheckBuilders(builders: readonly Builder[], look: Inspect = inspect): { problems: string[]; unread: string[] } {
  const problems: string[] = [];
  const unread: string[] = [];
  for (const { name, repository, commit, manifest, file } of builders) {
    try {
      look(repository, ({ head, tree }) => {
        usage(tree(commit), { manifest, file });
        if (head !== commit) usage(tree(head));
      });
    } catch (error) {
      (error instanceof NoAnswer ? unread : problems).push(`${name}: ${(error as Error).message}`);
    }
  }
  return { problems, unread };
}
