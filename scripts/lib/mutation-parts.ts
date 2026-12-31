/**
 * A mutation run of a contract made in several parts, on several machines, and
 * how they become one record. cargo-mutants deals the mutants out (`--shard`),
 * and each part says what it ran and the whole list it is a part of. No process
 * and no network. `pnpm mutants --shard` and `--merge` use it.
 */
import { nameOf, sourcesOf, suiteRecord, testsOf, type Found, type Mutant, type Outcome, type Suite, type SuiteRecord, type Survivor } from "./mutation.ts";

export interface MutationPart extends Pick<SuiteRecord, "tool" | "version" | "command" | "passes" | "date" | "seconds" | "jobs" | "sources" | "tests"> {
  suite: Suite;
  /** From 0, as cargo-mutants counts them. */
  part: number;
  of: number;
  machine: string;
  /** The name of every mutant of the suite, of all the parts, as `cargo mutants --list` gives them. */
  all: string[];
  /** The mutants of this part. */
  found: (Mutant & { outcome: Outcome })[];
  rerun: (Mutant & { outcome: Outcome })[];
}

export function parseShard(text: string): { part: number; of: number } {
  const [, part, of] = (/^(\d+)\/(\d+)$/.exec(text) ?? []).map(Number);
  if (part === undefined || part >= of) throw new Error("--shard is k/n, with k from 0 to n - 1");
  return { part, of };
}

export const partFile = ({ suite, part, of }: Pick<MutationPart, "suite" | "part" | "of">) => `mutation-part-${suite}-${part}-of-${of}.json`;

/** The pattern that makes `cargo mutants --re` take this mutant of a crate alone. */
export const exactly = (name: string, crate: string) => `^${name.replace(`contracts/${crate}/`, "").replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}$`;

/** What all the parts of one run have in common, and how to call it. */
const SHARED = { suite: "suite", of: "number of parts", tool: "tool", version: "version of the tool", command: "command", passes: "tests that ran", sources: "sources", tests: "tests", all: "list of mutants" } as const;

/** The record of a whole run, or an error that says why the parts are not one. */
export function mergeParts(parts: MutationPart[], root: string, earlier: Survivor[]): SuiteRecord {
  if (parts.length === 0) throw new Error("there is no part");
  const [first] = parts;
  for (const [key, name] of Object.entries(SHARED) as [keyof typeof SHARED, string][]) {
    if (parts.some((part) => JSON.stringify(part[key]) !== JSON.stringify(first[key]))) throw new Error(`the parts do not agree on the ${name}`);
  }
  const { suite, of, all, tool, version, command, passes, sources, tests } = first;
  for (let k = 0; k < of; k += 1) {
    const count = parts.filter(({ part }) => part === k).length;
    if (count !== 1) throw new Error(`part ${k} of ${of} is ${count === 0 ? "missing" : "there twice"}`);
  }
  if (parts.length !== of) throw new Error(`there are ${parts.length} parts, and the run has ${of}`);
  if (JSON.stringify(sources) !== JSON.stringify(sourcesOf(root, suite))) throw new Error("the source changed after the run");
  if (JSON.stringify(tests) !== JSON.stringify(testsOf(root, suite))) throw new Error("the tests changed after the run");

  const listed = new Set(all);
  const found: Found = new Map();
  for (const mutant of parts.flatMap((part) => part.found)) {
    const name = nameOf(mutant);
    if (!listed.has(name)) throw new Error(`${name} is not on the list of mutants`);
    if (found.has(name)) throw new Error(`${name} has two results`);
    found.set(name, mutant);
  }
  const missing = listed.size - found.size;
  if (missing > 0 || listed.size !== all.length) throw new Error(`${missing} of the ${all.length} mutants ${missing === 1 ? "has" : "have"} no result`);

  const rerun = parts.flatMap((part) => part.rerun);
  const again = new Set(rerun.map(nameOf));
  for (const [name, { outcome }] of found) if (outcome === "timeout" && !again.has(name)) throw new Error(`${name} timed out and did not run again alone`);
  return suiteRecord(
    root,
    {
      tool,
      version,
      command,
      passes,
      date: parts.map(({ date }) => date).sort()[0],
      seconds: Math.max(...parts.map(({ seconds }) => seconds)),
      jobs: Math.max(...parts.map(({ jobs }) => jobs)),
      machine: [...new Set([...parts].sort((a, b) => a.part - b.part).map(({ machine }) => machine))].join("; "),
      parts: of,
      sources,
      tests,
      rerun,
    },
    found,
    earlier,
  );
}
