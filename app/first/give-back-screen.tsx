"use client";

import { useRef, useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { SCALE, earnedWhileKept, formatCount, formatMoney, freeBonds, giveBack, isPotosiError, missingFor, wentThrough } from "@/lib/potosi";
import { ActionButton, BUTTON, BUTTON_SHAPE } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { Instead, useHandOver } from "./instead";
import { Caps, Document, Hairline, Line, Note, Screen, Title, Waiting } from "./parts";
import { useVisit, type Visit } from "./use-statement";

/** Screen 4: the dollars go back and, once nothing is owed, the bonds too. With nothing to give back, what to do instead. */
export function GiveBackScreen() {
  // Giving everything back ends on the next screen by itself.
  const [sending, setSending] = useState(false);
  const visit = useVisit();
  const lacks = visit === null || sending ? null : missingFor(visit.statement, visit.account.position.state).giveBack;
  useHandOver(lacks !== null, "give-back-submit");
  if (visit === null) return <Waiting place="giveBack" />;
  return lacks === null ? <GiveBackForm visit={visit} sending={sending} onSending={setSending} /> : <Instead action="giveBack" lacks={lacks} visit={visit} />;
}

function GiveBackForm({ visit, sending, onSending }: { visit: Visit; sending: boolean; onSending: (sending: boolean) => void }) {
  const { copy, locale } = useCopy();
  const { settle } = usePotosi();
  const { client, account, statement, price } = visit;
  const t = copy.giveBack;
  const [part, setPart] = useState(false);
  const field = useAmount(statement.returnable, statement.returnable, locale);
  const amount = part ? field.amount : statement.returnable;
  const unknown = useRef<{ owed: bigint; amount: bigint } | null>(null);
  const earned = useFollowing(async (reader, address) => {
    if (address === null) return null;
    const [{ items }, history] = await Promise.all([reader.activityOf(address), reader.officialValues()]);
    return earnedWhileKept(items, statement.kept, history, price.accrual);
  }).data;

  /** The dollars are back. With nothing owed the bonds follow; if they cannot, the next screen says so and offers it again. */
  async function finish(everything: boolean): Promise<string> {
    if (everything) await freeBonds(client, account.address).catch(() => {});
    await settle();
    return everything ? "/free" : "/account";
  }

  async function submit(): Promise<string> {
    onSending(true);
    try {
      const before = unknown.current;
      unknown.current = null;
      if (before !== null && (await wentThrough(client, account.address, before.owed, -before.amount))) {
        return await finish(before.amount === before.owed);
      }
      await giveBack(client, account.address, amount);
      return await finish(amount === statement.owed);
    } catch (error) {
      if (isPotosiError(error) && error.errorName === "Unconfirmed") unknown.current = { owed: statement.owed, amount };
      throw error;
    } finally {
      // The next screen is on its way: only a visit that stays here looks again.
      setTimeout(() => onSending(false), 1_000);
    }
  }

  return (
    <Screen
      place="giveBack"
      intro={
        <>
          <Title>{t.title}</Title>
          <p className="text-[16px] leading-[1.45] text-muted lg:text-[clamp(17px,0.95vw,19px)] lg:text-balance">{t.lead}</p>
        </>
      }
      actions={
        <>
          <ActionButton testId="give-back-submit" disabled={amount === 0n && !sending} action={submit}>
            {fill(t.submit, { amount: formatCount(amount, locale) })}
          </ActionButton>
          <Note>{t.note}</Note>
        </>
      }
    >
      <Document>
        <Caps as="h2">{t.account}</Caps>
        <Line label={t.owed} testId="give-back-owed">
          <span className="text-[20px]">{formatMoney(statement.owed, locale)}</span>
        </Line>
        <p className="text-[13px] text-muted">{t.cost}</p>
        <Hairline />
        <Line label={t.bonds} testId="give-back-bonds">
          <span className="text-[20px]">{formatMoney(statement.value, locale)}</span>
        </Line>
        <p className="text-[13px] text-positive" data-testid="earned-kept">
          {earned !== null && earned >= SCALE / 100n ? fill(t.earned, { amount: formatMoney(earned, locale) }) : t.earning}
        </p>
      </Document>
      {part ? (
        <Document gap="gap-2.5">
          <AmountField id="give-back-amount" label={t.partLabel} text={field.text} onType={field.type} describedBy="give-back-up-to" />
          <p id="give-back-up-to" className="text-[13px] text-muted">
            {fill(t.upTo, { amount: formatMoney(statement.returnable, locale) })}
          </p>
        </Document>
      ) : (
        <button type="button" data-testid="give-back-part" onClick={() => setPart(true)} className={`${BUTTON_SHAPE} ${BUTTON.link}`}>
          {t.part}
        </button>
      )}
    </Screen>
  );
}
