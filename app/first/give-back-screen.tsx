"use client";

import { useCopy } from "@/app/copy";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { COST_OF_DOLLARS, accountAfter, earnedWhileKept, giveBack, mostWithdrawable, offeredToWithdraw, statementOf } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { CENT, useFigures } from "./figures";
import { Instead, useHandOver } from "./instead";
import { missingOf } from "./missing";
import { Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

/** Screen 4: dollars go back, all or part, and the bonds stay where they are. With nothing to give back, what to do instead. */
export function GiveBackScreen() {
  const { shown, sending, hold } = useHeld(useVisit());
  const lacks = shown === null || sending ? null : missingOf(shown).giveBack;
  useHandOver(lacks !== null, "give-back-submit");
  if (shown === null) return <Waiting place="dollars" />;
  return (
    <PendingGate place="dollars" visit={shown}>
      {lacks === null ? <GiveBackForm visit={shown} hold={hold} /> : <Instead action="giveBack" lacks={lacks} visit={shown} />}
    </PendingGate>
  );
}

function GiveBackForm({ visit, hold }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"] }) {
  const { copy } = useCopy();
  const { money, exactMoney, bonds } = useFigures();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const t = copy.giveBack;
  const most = statement.returnable;
  const input = useAmount(most, most);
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

  return (
    <Screen back="/account" place="dollars" intro={<Title>{t.title}</Title>}>
      <AmountPaper
        field={
          <AmountField
            id="give-back-amount"
            label={t.amount}
            unit="dollars"
            input={input}
            hint={fill(short ? t.upToHeld : t.upTo, { owed: money(statement.owed), held: money(account.balances.ptsi) })}
            above={fill(short ? t.aboveHeld : t.above, { amount: money(most) })}
          />
        }
        lines={
          <>
            <Line label={t.left} testId="give-back-left">
              {money(after.owed)}
            </Line>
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
        action={
          <ActionButton testId="give-back-submit" replace disabled={amount === 0n} action={() => hold(() => send({ kind: "repay", amount }, () => giveBack(client, account.address, amount)))}>
            {input.fault === "above" ? copy.amount.less : amount === 0n ? t.submitEmpty : fill(t.submit, { amount: exactMoney(amount) })}
          </ActionButton>
        }
      />
    </Screen>
  );
}
