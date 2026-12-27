/** `pnpm february`: checks the record against its sources and prints the replay. */
import record from "../../docs/evidence/february-2026.json" with { type: "json" };
import { replayFebruary } from "../../lib/potosi/february.ts";
import { formatAmount } from "../../lib/potosi/units.ts";
import { checkSources } from "./february-source.ts";

const dollars = (value: bigint) => `$${formatAmount(value)}`;
const price = (value: bigint | null) => (value === null ? "none" : `$${formatAmount(value, { minDecimals: 7 })}`);

export async function main(args: string[]): Promise<number> {
  const unknown = args.find((arg) => arg !== "--offline");
  if (unknown !== undefined) throw new Error(`unknown option ${unknown}; usage: pnpm february [--offline]`);

  let ok = true;
  if (!args.includes("--offline")) {
    const problems = await checkSources(record.facts);
    for (const problem of problems) console.log(`MISMATCH ${problem}`);
    console.log(`${record.facts.length - problems.length} of ${record.facts.length} numbers match their sources`);
    ok = problems.length === 0;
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
