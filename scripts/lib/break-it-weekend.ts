/**
 * Weekend: nobody publishes an official value and the mint limit falls with its
 * age. A network's clock cannot be moved, and this run does not touch the data
 * of the shared price contract, so the attack is made against the age the
 * official value really has. The schedule is checked against the contract.
 */
import { ONE } from "./break-it.ts";
import { account, amountOf, PRICE, Run, view } from "./break-it-net.ts";
import { aboveLimit, deposit } from "./break-it-terms.ts";
import { DOCUMENTED_SCHEDULE, maxLtvBps, scheduleTable, type Schedule } from "./break-it-schedule.ts";

export function weekend(run: Run): void {
  const params = view(PRICE, "params") as Schedule;
  const documented = Object.entries(DOCUMENTED_SCHEDULE).every(
    ([name, value]) => params[name as keyof Schedule] === value,
  );
  run.check(documented, "the contract's limit parameters are not the documented ones");
  console.log("  the schedule with the contract's parameters:");
  console.log(scheduleTable(params));

  const age = () => Number(amountOf(PRICE, "staleness_secs"));
  const before = age();
  const ltv = Number(amountOf(PRICE, "max_ltv_bps"));
  const after = age();
  console.log(
    `  the official value is ${(after / 3600).toFixed(1)} h old: ` +
      `the rule gives ${maxLtvBps(after, params)} bps, the contract ${ltv} bps`,
  );
  run.check(
    ltv <= maxLtvBps(before, params) && ltv >= maxLtvBps(after, params),
    "the contract's limit does not follow the schedule",
  );
  if (ltv === 0) {
    throw new Error("minting is paused, the data is over 96 h old: run report-nav first");
  }

  const user = account("attacker");
  deposit(user, 100n * ONE);
  aboveLimit(run, user);

  console.log(
    "  not shown here: the 42-hour weekend itself. It is covered by the contract tests\n" +
      "  the_age_of_the_data_drives_the_limit (contracts/vault/src/test/time.rs) and\n" +
      "  limit_at_42_h (contracts/price/src/test/mint_limit.rs), and by the simulated screen.",
  );
}
