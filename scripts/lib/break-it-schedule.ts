/**
 * The mint limit by age of the official value is in lib/potosi/break-it-rules.ts,
 * which the app's Break It screen uses too. Here is the table the script prints.
 */
import { maxLtvBps, type Schedule } from "../../lib/potosi/break-it-rules.ts";

export {
  DOCUMENTED_SCHEDULE,
  followsSchedule,
  isDocumented,
  maxLtvBps,
  type Schedule,
} from "../../lib/potosi/break-it-rules.ts";

const HOUR = 3600;

export function scheduleTable(params: Schedule): string {
  const ages: [string, number][] = [
    ["0 h", 0],
    ["12 h", 12 * HOUR],
    ["42 h", 42 * HOUR],
    ["72 h", 72 * HOUR],
    ["96 h", 96 * HOUR],
    ["96 h + 1 s", 96 * HOUR + 1],
  ];
  return ages
    .map(([label, age]) => `    ${label.padEnd(11)} ${maxLtvBps(age, params)} bps`)
    .join("\n");
}
