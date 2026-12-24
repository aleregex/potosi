/**
 * The state of the transfers, one JSON file each under the git-ignored
 * .potosi/cctp/. They hold addresses, signed transactions and attestations,
 * all public once sent; no key. A lock keeps two runs from signing at once.
 */
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Transfer } from "./cctp-flow.ts";

export function store(dir: string) {
  const file = (id: string) => join(dir, `${id}.json`);
  return {
    save(transfer: Transfer): void {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      // Written aside and moved, so that an interruption never leaves half a file.
      const aside = `${file(transfer.id)}.tmp`;
      writeFileSync(aside, `${JSON.stringify(transfer, null, 2)}\n`, { mode: 0o600, flush: true });
      renameSync(aside, file(transfer.id));
    },
    /** Every transfer, oldest first. */
    all(): Transfer[] {
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        return [];
      }
      return names
        .filter((name) => name.endsWith(".json"))
        .sort()
        .map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as Transfer);
    },
    /** Returns the function that releases it. */
    lock(): () => void {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const path = join(dir, "lock");
      const take = () => writeFileSync(path, String(process.pid), { flag: "wx" });
      try {
        take();
      } catch {
        const holder = Number(readFileSync(path, "utf8"));
        if (alive(holder)) throw new Error(`another pnpm cctp is running (process ${holder})`);
        rmSync(path, { force: true });
        take();
      }
      return () => rmSync(path, { force: true });
    },
  };
}

function alive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
