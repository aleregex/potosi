"use client";

import { useCopy } from "@/app/copy";
import { ACTION_PATH } from "@/app/ui/frame";
import { fill } from "@/lib/i18n";
import { accountAfter, heldByDebt, isPotosiError, moveBonds, offeredToWithdraw, statementOf, worthOf } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { useFigures } from "./figures";
import { Instead, useHandOver } from "./instead";
import { missingOf } from "./missing";
import { ButtonLink, Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

type Kind = "deposit" | "withdraw";
type Hold = ReturnType<typeof useHeld>["hold"];

/** Bonds from the wallet into Potosí, or back: how many, what that changes, and the receipt. With none to move, what to do instead. */
export function MoveScreen({ kind }: { kind: Kind }) {
  const { shown, sending, hold } = useHeld(useVisit());
  const lacks = shown === null || sending ? null : missingOf(shown)[kind];
  useHandOver(lacks !== null, `${kind}-submit`);
  if (shown === null) return <Waiting />;
  return (
    <PendingGate visit={shown}>
      {lacks === null ? <MoveForm kind={kind} visit={shown} hold={hold} /> : <Instead action={kind} lacks={lacks} visit={shown} />}
    </PendingGate>
  );
}

/** The bonds that cannot go yet, and what frees them all. */
function Held({ held, owed }: { held: string; owed: string }) {
  const { copy } = useCopy();
  const t = copy.move.withdraw;
  return (
    <section data-testid="withdraw-held" className="flex flex-col gap-2 border-t border-line pt-3">
      <Line label={t.held} testId="held-bonds">
        {held}
      </Line>
      <Line label={t.free} testId="held-owed">
        {owed}
      </Line>
      <ButtonLink href={ACTION_PATH.giveBack} look="outlined" testId="held-give-back">
        {copy.account.actions.giveBack}
      </ButtonLink>
    </section>
  );
}

function MoveForm({ kind, visit, hold }: { kind: Kind; visit: Visit; hold: Hold }) {
  const { copy } = useCopy();
  const { money, bonds, exactBonds } = useFigures();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const t = copy.move;
  const words = t[kind];
  const owing = kind === "withdraw" && statement.owed > 0n;
  const most = kind === "deposit" ? statement.wallet : offeredToWithdraw(account.withdrawable, statement.owed);
  const held = kind === "withdraw" ? heldByDebt(statement.kept, account.withdrawable, statement.owed) : 0n;
  // While something is owed, how many bonds to take is a decision: nothing is proposed.
  const input = useAmount(owing ? null : most, most);
  const { amount } = input;
  const after = statementOf(accountAfter(account, kind, amount), price);
  const limits = { bonds: exactBonds(most), owed: money(statement.owed) };

  return (
    <Screen back="room" intro={<Title>{words.title}</Title>} more={held === 0n ? undefined : <Held held={bonds(held)} owed={money(statement.owed)} />}>
      <AmountPaper
        field={
          <AmountField
            id={`${kind}-amount`}
            label={t.amount}
            unit="bonds"
            input={input}
            hint={fill(owing ? copy.move.withdraw.upToOwing : words.upTo, limits)}
            above={fill(owing ? copy.move.withdraw.aboveOwing : words.above, limits)}
          />
        }
        lines={
          <>
            <Line label={words.kept} testId={`${kind}-kept`}>
              {bonds(after.kept)}
            </Line>
            <Line label={words.wallet} testId={`${kind}-wallet`}>
              {bonds(after.wallet)}
            </Line>
            {kind === "deposit" ? (
              <Line label={words.then} testId={`${kind}-then`}>
                {money(after.ready)}
              </Line>
            ) : (
              <Line label={t.worth} testId={`${kind}-worth`}>
                {money(worthOf(amount, price))}
              </Line>
            )}
          </>
        }
        note={words.happens}
        action={
          <ActionButton
            testId={`${kind}-submit`}
            replace
            disabled={amount === 0n}
            // The most that can be withdrawn moves with the price, which may be newer than the one on screen.
            explain={(error, text) => (owing && isPotosiError(error) && error.errorName === "AboveLimit" ? copy.move.withdraw.moved : text)}
            action={() => hold(() => send({ kind, amount }, () => moveBonds(client, account.address, kind, amount)))}
          >
            {input.fault === "above" ? copy.amount.less : amount === 0n ? t.empty : fill(words.submit, { bonds: exactBonds(amount) })}
          </ActionButton>
        }
      />
    </Screen>
  );
}
