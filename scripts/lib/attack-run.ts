/**
 * What the scheduled attack run (.github/workflows/attack-run.yml) reports and
 * how it ends. Pure: no network.
 *
 * `pnpm break-it --json` and `pnpm keeper --demo --json` each write a report.
 * The run fails on anything the contracts or our scripts answered that is not
 * what had to happen. It does not fail when testnet gave no answer: the same
 * line `pnpm judge --live` draws with `NoAnswer` (scripts/lib/judge-net.ts),
 * read here from what the `stellar` CLI and Horizon print.
 */
import type { RecordedAttack, RecordedStep } from "../../lib/potosi/break-it-record.ts";

/** No connection, a timeout, a 429 or a server error, or a network too busy to take a transaction. A contract's refusal or any 4xx but 429 is an answer. */
const SILENT =
  /client error \((connect|sendrequest)\)|error sending request|tcp connect|dns error|connection (refused|reset|closed)|timed out|ETIMEDOUT|submission timeout|fetch failed|did not answer|HTTP status server error|(status code:|rejected|answered|server returned)\D{0,3}(429|5\d\d)\b|preflight queue full|retry later|too many requests|TxInsufficientFee/i;

export const isSilent = (message: string) => SILENT.test(message);

/** The attacks of `pnpm break-it --no-admin`: these have to run. */
export const SCHEDULED_ATTACKS = ["over-mint", "thieving-agent", "weekend"] as const;

export type ReportedAttack = Omit<RecordedAttack, "oracles"> & {
  /** Set when testnet gave no answer before the attack had shown anything wrong. */
  unanswered?: string;
};

/** What stopped a script before or after its attacks or checks. */
export interface Stopped {
  message: string;
  unanswered: boolean;
}

export interface BreakItReport {
  time: string;
  vault: string;
  attacks: ReportedAttack[];
  /** Whether the shared contracts were left as found. null when that was not read. */
  clean: boolean | null;
  stopped: Stopped | null;
}

export interface ReportedCheck {
  title: string;
  decision: string;
  reason: string;
  hash: string | null;
  error: string | null;
  unanswered: boolean;
}

export interface KeeperReport {
  time: string;
  vault: string;
  checks: ReportedCheck[];
  /** What did not end as docs/agent.md says (`demoFailures`). */
  failures: string[];
  /** Every transaction the demo sent. */
  steps: RecordedStep[];
  stopped: Stopped | null;
}

export const stoppedBy = (error: unknown): Stopped => {
  const message = error instanceof Error ? error.message : String(error);
  // The first line says what was run, and the CLI's own error comes further down.
  const [first, ...rest] = message.split("\n").map((line) => line.trim()).filter(Boolean);
  const why = rest.find((line) => line.includes("error:")) ?? rest[0];
  return { message: [first, why].filter(Boolean).join(" ").slice(0, 600), unanswered: isSilent(message) };
};

/**
 * How one attack is reported. `wrong` are its failed checks without the error
 * that cut it short, `thrown` that error's whole message.
 */
export function reportAttack(result: ReportedAttack, wrong: string[], thrown: string | null): ReportedAttack {
  const unanswered = thrown !== null && wrong.length === 0 && isSilent(thrown);
  return unanswered ? { ...result, unanswered: result.detail } : result;
}

export type Outcome = "passed" | "failed" | "unanswered";

export interface Verdict {
  outcome: Outcome;
  failed: string[];
  unanswered: string[];
}

export function verdict(breakIt: BreakItReport | null, keeper: KeeperReport | null): Verdict {
  const failed: string[] = [];
  const unanswered: string[] = [];
  const stopped = (who: string, { message, unanswered: silent }: Stopped) =>
    (silent ? unanswered : failed).push(`${who}: ${message}`);

  if (breakIt === null) failed.push("break-it wrote no report");
  else {
    for (const attack of breakIt.attacks) {
      const scheduled = (SCHEDULED_ATTACKS as readonly string[]).includes(attack.id);
      if (attack.unanswered !== undefined) unanswered.push(`${attack.id}: ${attack.unanswered}`);
      else if (attack.status === "failed") failed.push(`${attack.id}: ${attack.detail}`);
      else if (attack.status === "skipped" && scheduled) failed.push(`${attack.id} was not run`);
    }
    if (breakIt.stopped) stopped("break-it", breakIt.stopped);
    else {
      for (const id of SCHEDULED_ATTACKS) {
        if (!breakIt.attacks.some((attack) => attack.id === id)) failed.push(`${id} is not in the report`);
      }
      if (breakIt.clean === null) failed.push("break-it did not say how it left the contracts");
    }
    if (breakIt.clean === false) failed.push("the shared contracts were not left as they were found");
  }

  if (keeper === null) failed.push("keeper --demo wrote no report");
  else {
    // With a check that got no answer the demo could not run its course, whatever the others show.
    const silent = keeper.checks.some((check) => check.unanswered);
    for (const failure of keeper.failures) (silent ? unanswered : failed).push(`keeper --demo: ${failure}`);
    if (keeper.stopped) stopped("keeper --demo", keeper.stopped);
    else if (keeper.checks.length !== 3) failed.push("keeper --demo did not make its three checks");
  }

  const outcome = failed.length > 0 ? "failed" : unanswered.length > 0 ? "unanswered" : "passed";
  return { outcome, failed, unanswered };
}

export const exitCodeOf = ({ outcome }: Verdict): 0 | 1 => (outcome === "failed" ? 1 : 0);

const link = (hash: string) => `[${hash.slice(0, 8)}…](https://stellar.expert/explorer/testnet/tx/${hash})`;
/** One table cell or list line: no new lines, no column breaks. */
const cell = (text: string) => text.replace(/\s+/g, " ").replace(/\|/g, "\\|").replace(/</g, "&lt;");

function stepLine(step: RecordedStep): string {
  if (step.kind === "simulation") return `${cell(step.label)}: refused in simulation, ${step.errorName} (${step.errorCode}), not sent`;
  const how = step.kind === "failed-tx" ? `failed on testnet, ${step.errorName}` : "went through";
  return `${cell(step.label)}: ${how}, ${link(step.hash)}`;
}

const OUTCOMES: Record<Outcome, string> = {
  passed: "Every attack was refused and the helper did as docs/agent.md says.",
  failed: "**Failed.** Something did not end as it has to.",
  unanswered: "**Testnet did not answer**, so part of the run shows nothing. This is not a failure of Potosí.",
};

export function markdown(time: string, breakIt: BreakItReport | null, keeper: KeeperReport | null): string {
  const found = verdict(breakIt, keeper);
  const vault = breakIt?.vault ?? keeper?.vault;
  const lines = ["## Attack run", "", `${time} · Stellar testnet · vault \`${vault ?? "unknown"}\``, "", OUTCOMES[found.outcome], ""];
  for (const reason of [...found.failed, ...found.unanswered]) lines.push(`- ${cell(reason)}`);

  for (const attack of breakIt?.attacks ?? []) {
    const state = attack.unanswered !== undefined ? "no answer from testnet" : attack.status === "rejected" ? "refused, as expected" : attack.status === "failed" ? "FAILED" : "not run";
    lines.push("", `### ${attack.id}: ${state}`, "");
    if (attack.status === "skipped") lines.push(cell(attack.detail));
    for (const step of attack.steps) lines.push(`- ${stepLine(step)}`);
  }

  lines.push("", "### The helper (keeper --demo)", "");
  for (const check of keeper?.checks ?? []) {
    const sent = check.hash ? `, ${link(check.hash)}` : "";
    lines.push(`- ${cell(check.title)}: ${cell(check.decision)}${sent}${check.error ? `. Error: ${cell(check.error)}` : ""}`);
  }
  if (keeper && keeper.steps.length > 0) {
    lines.push("", "<details><summary>Every transaction of the demo</summary>", "");
    for (const step of keeper.steps) lines.push(`- ${stepLine(step)}`);
    lines.push("", "</details>");
  }
  return `${lines.join("\n")}\n`;
}
