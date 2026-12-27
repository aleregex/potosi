/**
 * `pnpm february`: checks the record against its sources and prints the replay.
 * When every number matches it writes down the date and what file it compared;
 * `--offline` and `pnpm judge` fail if the file has changed since.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { replayFebruary } from "../../lib/potosi/february.ts";
import { formatAmount } from "../../lib/potosi/units.ts";
import { comparedProblems, FEBRUARY_FILE, withCompared, type FebruaryRecord } from "./february-record.ts";
import { checkSources, type Fact } from "./february-source.ts";

const dollars = (value: bigint) => `$${formatAmount(value)}`;
const price = (value: bigint | null) => (value === null ? "none" : `$${formatAmount(value, { minDecimals: 7 })}`);

export async function main(args: string[]): Promise<number> {
  const unknown = args.find((arg) => arg !== "--offline");
  if (unknown !== undefined) throw new Error(`unknown option ${unknown}; usage: pnpm february [--offline]`);

  const path = new URL(`../../${FEBRUARY_FILE}`, import.meta.url);
  const record = JSON.parse(readFileSync(path, "utf8")) as FebruaryRecord & { facts: Fact[] };
  let ok = true;
  if (args.includes("--offline")) {
    const problems = comparedProblems(record);
    for (const problem of problems) console.log(`MISMATCH ${problem}`);
    if (problems.length === 0) console.log(`${record.facts.length} numbers, unchanged since they were compared with their sources on ${record.compared!.at.slice(0, 10)}`);
    ok = problems.length === 0;
  } else {
    const problems = await checkSources(record.facts);
    for (const problem of problems) console.log(`MISMATCH ${problem}`);
    console.log(`${record.facts.length - problems.length} of ${record.facts.length} numbers match their sources`);
    ok = problems.length === 0;
    if (ok) writeFileSync(path, `${JSON.stringify(withCompared(record, new Date().toISOString()), null, 2)}\n`);
  }

  const replay = replayFebruary();
  console.log(`official value   ${price(replay.officialValue)}`);
  console.log(`market price     ${price(replay.priceBefore)} before, ${price(replay.pushedPrice)} pushed`);
  replay.loans.forEach(({ asked, bonds, naive, refusal }, index) => {
    const answer = refusal === null ? "lent" : `refused, ${refusal.errorName} (${refusal.code})`;
    console.log(`loan ${index + 1}           asks ${dollars(asked)} over ${formatAmount(bonds)} bonds; naive lender gives ${dollars(naive)}; Potosí: ${answer}`);
  });
  console.log(`naive lender     lent ${dollars(replay.naiveLent)} against bonds worth ${dollars(replay.bondsWorth)}`);
  console.log(`Potosí           lent ${dollars(replay.potosiLent)}`);
  const { oneSource, later } = replay;
  console.log(`one source of 3  price ${price(oneSource.price)}, limit ${dollars(oneSource.limit)}, the rest refused: ${oneSource.refusal?.errorName} (${oneSource.refusal?.code})`);
  console.log(`at 00:25         price ${price(later.price)}, ${dollars(later.lent)} can be had again`);
  for (const problem of replay.problems) console.log(`MISMATCH ${problem}`);
  ok &&= replay.passed;
  console.log(ok ? "OK" : "FAILED");
  return ok ? 0 : 1;
}
