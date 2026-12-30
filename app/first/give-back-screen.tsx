"use client";

import { useCopy } from "@/app/copy";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { COST_OF_DOLLARS, accountAfter, earnedWhileKept, giveBack, mostWithdrawable, offeredToWithdraw, statementOf, type Missing } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { CENT, useFigures } from "./figures";
import { FirstFor } from "./first";
import { Instead, useHandOver } from "./instead";
import { missingOf } from "./missing";
import { Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { useInSheet } from "./sheet";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

/** Screen 4: dollars go back, all or part, and the bonds stay where they are. With nothing to give back, a sheet shows the form with what is missing, and the address says what to do instead. */
export function GiveBackScreen() {
  const inSheet = useInSheet() !== null;
  const { shown, sending, hold } = useHeld(useVisit());
  const lacks = shown === null || sending ? null : missingOf(shown).giveBack;
  useHandOver(lacks !== null, "give-back-submit");
  if (shown === null) return <Waiting />;
  return (
    <PendingGate visit={shown}>
      {lacks === null || inSheet ? <GiveBackForm key={lacks === null ? "ready" : "waiting"} visit={shown} hold={hold} lacks={lacks} /> : <Instead action="giveBack" lacks={lacks} visit={shown} />}
    </PendingGate>
  );
}

function GiveBackForm({ visit, hold, lacks }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"]; lacks: Missing | null }) {
  const { copy } = useCopy();
  const { money, exactMoney, shortMoney, bonds } = useFigures();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const t = copy.giveBack;
  const off = lacks !== null;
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

  return (
    <Screen back="room" intro={<Title>{t.title}</Title>}>
      <AmountPaper
        first={off ? <FirstFor action="giveBack" lacks={lacks} visit={visit} /> : null}
        field={
          <AmountField
            id="give-back-amount"
            label={t.amount}
            unit="dollars"
            input={input}
            hint={fill(t.upTo, { owed: money(statement.owed), held: money(account.balances.ptsi) })}
            above={fill(short ? t.aboveHeld : t.above, { amount: money(most) })}
            off={off}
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
        help={
          off ? null : (
            <span className="text-positive" data-testid="earned-kept">
              {earned !== null && earned >= CENT ? fill(t.earned, { amount: money(earned) }) : t.earning}
            </span>
          )
        }
        action={
          <ActionButton testId="give-back-submit" replace look={off ? "off" : "primary"} disabled={off || amount === 0n} doing={{ title: fill(copy.progress.doing.giveBack, { amount: shortMoney(amount) }), steps: ["network"] }} action={() => hold(() => send({ kind: "repay", amount }, () => giveBack(client, account.address, amount)))}>
            {off ? copy.account.actions.giveBack : input.fault === "above" ? copy.amount.less : amount === 0n ? t.submitEmpty : fill(t.submit, { amount: exactMoney(amount) })}
          </ActionButton>
        }
      />
    </Screen>
  );
}
