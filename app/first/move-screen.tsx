"use client";

import { useCopy } from "@/app/copy";
import { ACTION_PATH } from "@/app/ui/frame";
import { fill } from "@/lib/i18n";
import { accountAfter, heldByDebt, isPotosiError, moveBonds, offeredToWithdraw, statementOf, worthOf, type Missing } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { useFigures } from "./figures";
import { FirstFor } from "./first";
import { Instead, useHandOver } from "./instead";
import { missingOf } from "./missing";
import { ButtonLink, Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { useInSheet } from "./sheet";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

type Kind = "deposit" | "withdraw";
type Hold = ReturnType<typeof useHeld>["hold"];

/** Bonds from the wallet into Potosí, or back: how many, what that changes, and the receipt. With none to move, a sheet shows the form with what is missing, and the address says what to do instead. */
export function MoveScreen({ kind }: { kind: Kind }) {
  const inSheet = useInSheet() !== null;
  const { shown, sending, hold } = useHeld(useVisit());
  const lacks = shown === null || sending ? null : missingOf(shown)[kind];
  useHandOver(lacks !== null, `${kind}-submit`);
  if (shown === null) return <Waiting />;
  return (
    <PendingGate visit={shown}>
      {lacks === null || inSheet ? <MoveForm key={lacks === null ? "ready" : "waiting"} kind={kind} visit={shown} hold={hold} lacks={lacks} /> : <Instead action={kind} lacks={lacks} visit={shown} />}
    </PendingGate>
  );
}

/** The bonds that cannot go yet, and what frees them all. */
function Held({ held, owed }: { held: string; owed: string }) {
  const { copy } = useCopy();
  const t = copy.move.withdraw;
  return (
    <section data-testid="withdraw-held" className="flex flex-col gap-2">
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

function MoveForm({ kind, visit, hold, lacks }: { kind: Kind; visit: Visit; hold: Hold; lacks: Missing | null }) {
  const { copy } = useCopy();
  const { money, bonds, exactBonds } = useFigures();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const t = copy.move;
  const words = t[kind];
  const owing = kind === "withdraw" && statement.owed > 0n;
  const off = lacks !== null;
  const most = off ? 0n : kind === "deposit" ? statement.wallet : offeredToWithdraw(account.withdrawable, statement.owed);
  const held = kind === "withdraw" && !off ? heldByDebt(statement.kept, account.withdrawable, statement.owed) : 0n;
  // While something is owed, how many bonds to take is a decision: nothing is proposed.
  const input = useAmount(owing || off ? null : most, most);
  const { amount } = input;
  const after = statementOf(accountAfter(account, kind, amount), price);
  const limits = { bonds: exactBonds(most), owed: money(statement.owed) };

  return (
    <Screen back="room" intro={<Title>{words.title}</Title>}>
      <AmountPaper
        first={off ? <FirstFor action={kind} lacks={lacks} visit={visit} /> : null}
        field={
          <AmountField
            id={`${kind}-amount`}
            label={t.amount}
            unit="bonds"
            input={input}
            hint={fill(owing ? copy.move.withdraw.upToOwing : words.upTo, limits)}
            above={fill(owing ? copy.move.withdraw.aboveOwing : words.above, limits)}
            off={off}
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
        help={off ? null : words.happens}
        details={held === 0n ? null : <Held held={bonds(held)} owed={money(statement.owed)} />}
        action={
          <ActionButton
            testId={`${kind}-submit`}
            replace
            look={off ? "off" : "primary"}
            disabled={off || amount === 0n}
            // The most that can be withdrawn moves with the price, which may be newer than the one on screen.
            explain={(error, text) => (owing && isPotosiError(error) && error.errorName === "AboveLimit" ? copy.move.withdraw.moved : text)}
            doing={{ title: fill(copy.progress.doing[kind], { bonds: bonds(amount) }), steps: ["network"] }}
            action={() => hold(() => send({ kind, amount }, () => moveBonds(client, account.address, kind, amount)))}
          >
            {off ? copy.account.actions[kind] : input.fault === "above" ? copy.amount.less : amount === 0n ? t.empty : fill(words.submit, { bonds: exactBonds(amount) })}
          </ActionButton>
        }
      />
    </Screen>
  );
}
