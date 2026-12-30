/**
 * Records a repository that builds on the client package, in
 * docs/evidence/builders.json, after reading it over HTTPS without signing in.
 *
 * Usage:
 *   pnpm builders:add --repo <public https git URL> --name "<name or handle>"
 *                     [--built "<what they built>"] [--relation "<relation to the author>"]
 *   pnpm builders:add --check
 *
 *   --dry-run   check everything and write nothing
 *   --check     read every recorded repository again
 *
 * What is not given is recorded as "not stated". Exit status: 0 when done, 1
 * when a repository cannot be added, an entry no longer holds or something could
 * not be checked, 2 for wrong arguments.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { addBuilder, builderProblems, BUILDERS_FILE, NOT_STATED, recheckBuilders, recordedBuilders, type Builder } from "./lib/builders.ts";

const USAGE = `Usage:
  pnpm builders:add --repo <public https git URL> --name "<name or handle>" [--built "<…>"] [--relation "<…>"] [--dry-run]
  pnpm builders:add --check`;
const ROOT = resolve(import.meta.dirname, "..");

function wrong(why?: string): never {
  console.error(why === undefined ? USAGE : `builders: ${why}\n${USAGE}`);
  process.exit(2);
}

function options() {
  const text = { type: "string" } as const;
  const flag = { type: "boolean" } as const;
  try {
    return parseArgs({ options: { repo: text, name: text, built: text, relation: text, "dry-run": flag, check: flag } }).values;
  } catch (error) {
    return wrong((error as Error).message);
  }
}

const { repo, name, built, relation, check, "dry-run": dry = false } = options();
const given = [repo, name, built, relation];
if (check ? dry || given.some((value) => value !== undefined) : repo === undefined || name === undefined) wrong(check ? "--check goes alone" : undefined);
if (given.some((value) => value !== undefined && value.trim() === "")) wrong("an option is empty");

try {
  const json = <T>(path: string) => JSON.parse(readFileSync(join(ROOT, path), "utf8")) as T;
  const own = json<{ repository: string }>("package.json").repository;
  const builders = json<Builder[]>(BUILDERS_FILE);
  const malformed = builderProblems(builders, own);
  if (malformed.length > 0) throw new Error(malformed.join("; "));

  if (check) {
    const { problems, unread } = recheckBuilders(builders);
    for (const problem of problems) console.error(`NO LONGER HOLDS  ${problem}`);
    for (const one of unread) console.error(`COULD NOT CHECK  ${one}`);
    if (problems.length + unread.length > 0) process.exitCode = 1;
    else console.log(`OK: ${recordedBuilders(builders.length)}${builders.length === 0 ? "" : ", and every entry holds"}`);
  } else {
    const candidate = { name: name!.trim(), repository: repo!.trim(), date: new Date().toISOString().slice(0, 10), built: built?.trim() ?? NOT_STATED, relation: relation?.trim() ?? NOT_STATED };
    const list = addBuilder(candidate, builders, own);
    console.log(JSON.stringify(list.find(({ repository }) => repository === candidate.repository), null, 2));
    if (dry) console.log("dry run: nothing was written");
    else {
      writeFileSync(join(ROOT, BUILDERS_FILE), `${JSON.stringify(list, null, 2)}\n`);
      console.log(`${recordedBuilders(list.length)}. Commit ${BUILDERS_FILE}`);
    }
  }
} catch (error) {
  console.error(`builders: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
