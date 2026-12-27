"use client";

import { useRef, useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { bondsMoved, formatCount, formatMoney, isPotosiError, missingFor, moveBonds, worthOf } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { Instead, useHandOver } from "./instead";
import { Caps, Document, Hairline, Line, Note, Screen, Title, Waiting } from "./parts";
import { useVisit, type Visit } from "./use-statement";

type Kind = "deposit" | "withdraw";

/** Bonds from the wallet into Potosí, or back: how many, what happens to them, and the receipt. With none to move, what to do instead. */
export function MoveScreen({ kind }: { kind: Kind }) {
  // While it works the bonds have already moved, and the form stays as it was.
  const [sent, setSent] = useState<Visit | null>(null);
  const visit = useVisit();
  const lacks = visit === null || sent !== null ? null : missingFor(visit.statement, visit.account.position.state)[kind];
  useHandOver(lacks !== null, `${kind}-submit`);
  if (visit === null) return <Waiting place={kind} />;
  return lacks === null ? <MoveForm kind={kind} visit={sent ?? visit} onSending={setSent} /> : <Instead action={kind} lacks={lacks} visit={visit} />;
}

function MoveForm({ kind, visit, onSending }: { kind: Kind; visit: Visit; onSending: (sent: Visit | null) => void }) {
  const { copy, locale } = useCopy();
  const { settle } = usePotosi();
  const { client, account, statement, price } = visit;
  const t = copy.move;
  const words = t[kind];
  const most = kind === "deposit" ? statement.wallet : statement.kept;
  const { amount, text, type } = useAmount(most, most, locale, formatCount);
  const unknown = useRef<{ kept: bigint; change: bigint } | null>(null);

  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);

  async function submit(): Promise<string> {
    clearTimeout(leaving.current);
    onSending(visit);
    try {
      // The last try had no answer: it may have worked, and must not be done twice.
      const before = unknown.current;
      unknown.current = null;
      if (before !== null && (await bondsMoved(client, account.address, before.kept, before.change))) {
        await settle();
        const newest = (await client.activityOf(account.address)).items.find((item) => item.kind === kind);
        return newest === undefined ? "/account" : `/receipt/${newest.hash}`;
      }
      const { hash } = await moveBonds(client, account.address, kind, amount);
      await settle();
      return `/receipt/${hash}`;
    } catch (error) {
      if (isPotosiError(error) && error.errorName === "Unconfirmed") unknown.current = { kept: statement.kept, change: kind === "deposit" ? amount : -amount };
      throw error;
    } finally {
      // The next screen is on its way: only a visit that stays here looks again.
      leaving.current = setTimeout(() => onSending(null), 1_000);
    }
  }

  return (
    <Screen
      back="/account"
      place={kind}
      intro={<Title>{words.title}</Title>}
      actions={
        <>
          <ActionButton testId={`${kind}-submit`} disabled={amount === 0n} action={submit}>
            {amount === 0n ? t.empty : fill(words.submit, { count: formatCount(amount, locale) })}
          </ActionButton>
          <Note>{words.note}</Note>
        </>
      }
    >
      <Document gap="gap-2.5">
        <AmountField id={`${kind}-amount`} label={t.amount} text={text} onType={type} describedBy={`${kind}-up-to`} />
        <p id={`${kind}-up-to`} className="text-[13px] text-muted" data-testid={`${kind}-up-to`}>
          {fill(words.upTo, { count: formatCount(most, locale) })}
        </p>
      </Document>
      <Document gap="gap-2">
        <Caps as="h2">{t.review}</Caps>
        <Line label={words.line} testId={`${kind}-count`}>
          {fill(copy.operations.bonds, { count: formatCount(amount, locale) })}
        </Line>
        <Line label={t.worth} testId={`${kind}-worth`}>
          {formatMoney(worthOf(amount, price), locale)}
        </Line>
        <Line label={t.cost}>{formatMoney(0n, locale)}</Line>
        <Hairline />
        <p className="text-[13px] leading-[1.4] text-muted lg:text-pretty">{words.happens}</p>
      </Document>
    </Screen>
  );
}
