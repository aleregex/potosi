/**
 * Names of files as the records, the pages and git write them: from the root of
 * the repository and with "/". Windows lists them with "\".
 */
import { globSync, symlinkSync } from "node:fs";
import { relative } from "node:path";

export const slashed = (path: string): string => path.replaceAll("\\", "/");

const BUILT = /(^|\/)(target|node_modules)$/;

/** The files under `root` that match, in the order of their names. Compiled code and dependencies are not looked into. */
export const filesIn = (root: string, patterns: string | string[]): string[] =>
  [...new Set(globSync(patterns, { cwd: root, exclude: (name) => BUILT.test(slashed(String(name))) }).map(slashed))].sort();

/** The name of `file` from `root`. */
export const nameIn = (root: string, file: string): string => slashed(relative(root, file));

/** Makes `path` lead to the folder `target`, an absolute path. Windows lets anybody make a junction, and a symbolic link only some; other systems ignore the word. */
export const linkFolder = (target: string, path: string): void => symlinkSync(target, path, "junction");
