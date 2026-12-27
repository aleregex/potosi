/** How `pnpm judge` prints what it found. */

export const CRITERIA = ["working product", "innovation", "market fit", "code quality"] as const;
export type Criterion = (typeof CRITERIA)[number];

export interface CheckResult {
  id: string;
  title: string;
  result: "PASS" | "FAIL";
  detail: string;
  ms: number;
  criteria: readonly Criterion[];
}

export interface Report {
  passed: boolean;
  live: boolean;
  seconds: number;
  /** Set when the network did not answer. What could not be compared failed for that reason alone. */
  network?: string;
  checks: CheckResult[];
}

export const line = ({ result, title, detail }: Pick<CheckResult, "result" | "title" | "detail">) => `${result}  ${title.padEnd(28)}  ${detail}`;

/** Everything after the line of each check: the count, then the checks that passed under each criterion. */
export function render({ checks, seconds, network }: Report): string {
  const failed = checks.filter(({ result }) => result === "FAIL");
  const count = `${checks.length - failed.length} of ${checks.length} checks passed in ${seconds.toFixed(1)} s`;
  const width = Math.max(...CRITERIA.map(({ length }) => length));
  return [
    "",
    failed.length === 0 ? count : `${count}. Failed: ${failed.map(({ title }) => title).join(", ")}`,
    ...(network === undefined ? [] : [`The problem is the network, not Potosí: ${network}.`, "What is recorded here could not be compared with it. The checks above that need no network did run."]),
    "",
    `${"Criterion".padEnd(width)}  Checks that passed`,
    `${"-".repeat(width)}  ${"-".repeat(18)}`,
    ...CRITERIA.map((criterion) => {
      const passed = checks.filter(({ result, criteria }) => result === "PASS" && criteria.includes(criterion));
      return `${criterion.padEnd(width)}  ${passed.map(({ title }) => title).join(", ") || "none"}`;
    }),
  ].join("\n");
}
