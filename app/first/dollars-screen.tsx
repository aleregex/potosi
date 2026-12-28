"use client";

import { useCopy } from "@/app/copy";
import { ACTION_PATH, useRoom } from "@/app/ui/frame";
import { ACTION_TEST_ID } from "./account-screen";
import { useFigures } from "./figures";
import { LimitBar } from "./limit-bar";
import { missingOf } from "./missing";
import { ButtonLink, Document, Lead, Line, Screen, Title, Waiting } from "./parts";
import { PriceNotice } from "./price-refresh";
import { useVisit } from "./use-statement";

/** Behind "Your dollars": what is in the wallet, what is owed, what else can be taken, and what is at stake. */
export function DollarsScreen() {
  useRoom("dollars");
  const { copy } = useCopy();
  const { money } = useFigures();
  const visit = useVisit();
  if (visit === null) return <Waiting place="dollars" />;
  const { statement, account } = visit;
  const t = copy.dollars;
  const first = missingOf(visit).giveBack === null ? "giveBack" : "get";
  return (
    <Screen
      back="/account"
      place="dollars"
      intro={
        <>
          <Title>{t.title}</Title>
          <Lead>{t.lead}</Lead>
        </>
      }
      actions={
        <>
          <PriceNotice />
          {(["get", "giveBack"] as const)
            .filter((action) => action === "get" || statement.owed > 0n)
            .toSorted((a) => (a === first ? -1 : 1))
            .map((action) => (
              <ButtonLink key={action} href={ACTION_PATH[action]} look={action === first ? "primary" : "outlined"} testId={ACTION_TEST_ID[action]}>
                {t[action]}
              </ButtonLink>
            ))}
        </>
      }
    >
      <Document gap="gap-2.5">
        <Line label={t.held} testId="held">
          {money(account.balances.ptsi)}
        </Line>
        <Line label={t.owed} testId="owed">
          {money(statement.owed)}
        </Line>
        <Line label={t.available} testId="available">
          {money(statement.available)}
        </Line>
      </Document>
      <LimitBar visit={visit} explain />
    </Screen>
  );
}
