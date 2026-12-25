"use client";

import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { askTooMuch, formatMoney, formatWhole, saveRefusal, tabStore, tooMuch } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { ButtonLink, Caps, Document, Line, Screen, Title, Waiting } from "./parts";
import { useVisit } from "./use-statement";

/** Screen 5: nothing is owed, and an invitation to ask for too much. */
export function FreeScreen() {
  const { copy, locale } = useCopy();
  const visit = useVisit(({ statement }) => (statement.owed > 0n || statement.kept === 0n ? "/account" : null));
  if (visit === null) return <Waiting />;
  const t = copy.free;
  const { client, account, statement } = visit;
  const asked = formatWhole(tooMuch(statement.available), locale);
  const open = statement.available > 0n;

  return (
    <Screen
      actions={
        <>
          <ActionButton
            testId="ask-too-much"
            disabled={!open}
            action={async () => {
              saveRefusal(tabStore(), account.address, await askTooMuch(client, account.address));
              return "/refused";
            }}
          >
            {fill(t.submit, { asked })}
          </ActionButton>
          <ButtonLink href="/refused?skip" look="link" testId="skip">
            {t.skip}
          </ButtonLink>
        </>
      }
    >
      <Title>{t.title}</Title>
      <Document>
        <Caps as="h2">{t.account}</Caps>
        <Line label={t.bonds} testId="free-bonds">
          <span className="text-[20px]">{formatMoney(statement.value, locale)}</span>
        </Line>
        <Line label={t.owed} testId="free-owed">
          <span className="text-[20px]">{formatMoney(statement.owed, locale)}</span>
        </Line>
        <p className="text-[13px] text-positive">{t.note}</p>
      </Document>
      <section className="mt-2 flex flex-col gap-2.5 border-t border-ink pt-4">
        <h2 className="text-wrap font-serif text-[22px] font-semibold leading-[1.2]">{t.trapTitle}</h2>
        <p className="text-[16px] leading-[1.45] text-muted" data-testid="trap">
          {open
            ? fill(t.trap, { bonds: formatWhole(statement.value, locale), limit: formatWhole(statement.limit, locale), asked })
            : copy.account.paused}
        </p>
      </section>
    </Screen>
  );
}
