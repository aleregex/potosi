"use client";

import { useCopy } from "@/app/copy";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { COST_OF_DOLLARS, accountAfter, earnedWhileKept, giveBack, mostWithdrawable, offeredToWithdraw, statementOf, type Missing } from "@/lib/potosi";
import { AmountField, useAmount } from "./amount-field";
import { CENT, useFigures } from "./figures";
import { Instead, useHandOver, whyNot } from "./instead";
import { missingOf } from "./missing";
import { OperationSteps, useHeld } from "./operation-steps";
import { ButtonLink, Line, Waiting } from "./parts";
import { usePotosi } from "@/app/potosi-provider";
import { PendingGate } from "./pending";
import { useInSheet } from "./sheet";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

/** Screen 4: dollars go back, all or part, and the bonds stay where they are. With nothing to give back, a sheet shows the form with what is missing, and the address says what to do instead. */
export function GiveBackScreen() {
  const inSheet = useInSheet() !== null;
  const { shown, sending, hold } = useHeld(useVisit());
  const lacks = shown === null || sending ? null : missingOf(shown).giveBack;
  useHandOver(lacks !== null, "give-back-continue");
  if (shown === null) return <Waiting />;
  return (
    <PendingGate visit={shown}>
      {lacks === null || inSheet ? <GiveBackForm key={lacks === null ? "ready" : "waiting"} visit={shown} hold={hold} lacks={lacks} /> : <Instead action="giveBack" lacks={lacks} visit={shown} />}
    </PendingGate>
  );
}

function GiveBackForm({ visit, hold, lacks }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"]; lacks: Missing | null }) {
  const { copy } = useCopy();
  const { money, typed, shortMoney, bonds } = useFigures();
  const { mode } = usePotosi();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const t = copy.giveBack;
  const off = lacks !== null;
  const why = whyNot(copy.instead, "giveBack", lacks, statement, money);
  const most = off ? 0n : statement.returnable;
  const input = useAmount(off ? null : most, most);
  const { amount } = input;
  const short = most < statement.owed;
  const reading = useFollowing(async (reader, address) => {
    if (address === null) return null;
    const [{ items }, history, health] = await Promise.all([reader.activityOf(address), reader.officialValues(), reader.health()]);
    return { earned: earnedWhileKept(items, statement.kept, history, price.accrual), health };
  }).data;
  const changed = accountAfter(account, "repay", amount);
  const after = statementOf(changed, price);
  const earned = reading?.earned ?? null;

  const left = (
    <Line label={t.left} testId="give-back-left">
      {money(after.owed)}
    </Line>
  );
  return (
    <OperationSteps
      name="give-back"
      questions={[
        {
          title: t.title,
          field: (
            <AmountField
              id="give-back-amount"
              label={t.amount}
              unit="dollars"
              input={input}
              hint={why ?? fill(t.upTo, { owed: money(statement.owed), held: money(account.balances.ptsi) })}
              above={why ?? fill(short ? t.aboveHeld : t.above, { amount: money(most) })}
            />
          ),
          result:
            mode === "mainnet" && account.balances.ptsi < statement.owed ? (
              <div className="flex flex-col gap-3">
                {left}
                <ButtonLink href="/convert" look="outlined" testId="give-back-convert">
                  {copy.exchange.to_ptsi.flip}
                </ButtonLink>
              </div>
            ) : (
              left
            ),
          ready: !off && amount > 0n,
          cannot: off ? undefined : input.fault === "above" ? copy.amount.less : t.submitEmpty,
        },
      ]}
      main={{ label: t.you, value: typed.dollars(amount), testId: "give-back-pay" }}
      summary={
        <>
          {left}
          <Line label={t.cost} testId="give-back-cost">
            {money(COST_OF_DOLLARS)}
          </Line>
          {reading === null ? null : (
            <Line label={t.release} testId="give-back-release">
              {bonds(offeredToWithdraw(mostWithdrawable(changed.position, price, reading.health), after.owed))}
            </Line>
          )}
        </>
      }
      note={
        <span className="text-positive" data-testid="earned-kept">
          {earned !== null && earned >= CENT ? fill(t.earned, { amount: money(earned) }) : t.earning}
        </span>
      }
      doing={{ title: fill(copy.progress.doing.giveBack, { amount: shortMoney(amount) }), steps: ["network"] }}
      action={() => hold(() => send({ kind: "repay", amount }, () => giveBack(client, account.address, amount)))}
    />
  );
}
