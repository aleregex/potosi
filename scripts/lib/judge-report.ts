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
  /** Whether the app's tests were run. */
  tests?: boolean;
  seconds: number;
  /** Set when the network did not answer. What could not be compared failed for that reason alone. */
  network?: string;
  checks: CheckResult[];
}

/** Printed under the table, so that nobody reads it as more than it is. */
export const NOT_A_VERDICT = "These are checks of recorded evidence. None of them is a verdict on a criterion.";

export const line = ({ result, title, detail }: Pick<CheckResult, "result" | "title" | "detail">) => `${result}  ${title.padEnd(39)}  ${detail}`;

/** What a passing run leaves out. */
export const NOT_RUN = "Not run: any test, the build, the contracts and the mutants. Of those, only the records of their last runs were checked.";
export const ONLY_APP_TESTS = "Not run: the contracts' tests, the build, the end-to-end tests and the mutants. Of those, only the records of their last runs were checked.";

/** Everything after the line of each check: the count, what was checked for each criterion, and what that is not. */
export function render({ checks, seconds, network, tests }: Report): string {
  const failed = checks.filter(({ result }) => result === "FAIL");
  const count = `${checks.length - failed.length} of ${checks.length} checks passed in ${seconds.toFixed(1)} s`;
  const width = Math.max(...CRITERIA.map(({ length }) => length));
  return [
    "",
    failed.length === 0 ? count : `${count}. Failed: ${failed.map(({ title }) => title).join(", ")}`,
    ...(network === undefined ? [] : [`The problem is the network, not Potosí: ${network}.`, "What is recorded here could not be compared with it. The checks above that need no network did run."]),
    "",
    `${"Criterion".padEnd(width)}  What was checked, and passed`,
    `${"-".repeat(width)}  ${"-".repeat(28)}`,
    ...CRITERIA.map((criterion) => {
      const passed = checks.filter(({ result, criteria }) => result === "PASS" && criteria.includes(criterion));
      return `${criterion.padEnd(width)}  ${passed.map(({ title }) => title).join(", ") || "none"}`;
    }),
    "",
    tests ? ONLY_APP_TESTS : NOT_RUN,
    NOT_A_VERDICT,
  ].join("\n");
}
