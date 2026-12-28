"use client";

import Link from "next/link";
import { useCopy } from "@/app/copy";
import { ACTION_PATH, PLACE_PATH, useRoom } from "@/app/ui/frame";
import { useFollowing } from "@/app/ui/use-reading";
import { ACTION_TEST_ID } from "./account-screen";
import { BuyLink } from "./buy-screen";
import { useFigures } from "./figures";
import { ButtonLink, Document, Hairline, INLINE_LINK, Line, Lead, Screen, Title, Waiting } from "./parts";
import { TestBondsButton, useBondSource } from "./test-bonds";
import { useVisit } from "./use-statement";

/** Behind "Your bonds": where they are, and moving them. */
export function BondsScreen() {
  useRoom("bonds");
  const { copy } = useCopy();
  const { money, bonds } = useFigures();
  const visit = useVisit();
  const operations = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  const source = useBondSource(operations.data?.items ?? null);
  if (visit === null) return <Waiting place="bonds" />;
  const { statement } = visit;
  const t = copy.bonds;
  const none = statement.bonds === 0n;
  // Taking bonds out is there for whoever wants it, not something to push: only depositing is a main button.
  const first = statement.wallet > 0n ? "deposit" : "withdraw";
  return (
    <Screen
      back="/account"
      place="bonds"
      intro={
        <>
          <Title>{t.title}</Title>
          <Lead>{t.lead}</Lead>
        </>
      }
      actions={
        none ? (
          source.left ? <TestBondsButton statement={statement} look="primary" /> : null
        ) : (
          (["deposit", "withdraw"] as const)
            .toSorted((a) => (a === first ? -1 : 1))
            .map((action) => (
              <ButtonLink key={action} href={ACTION_PATH[action]} look={action === first && first === "deposit" ? "primary" : "outlined"} testId={ACTION_TEST_ID[action]}>
                {action === "withdraw" ? t.withdraw : statement.kept > 0n ? t.more : t.deposit}
              </ButtonLink>
            ))
        )
      }
      more={
        <section data-testid="bond-source" className="mt-2 flex flex-col gap-0.5 border-t border-line pt-3 text-[14px] leading-[1.4] text-muted">
          {none || !source.faucet ? null : <h2 className="font-medium text-ink">{copy.account.trial.title}</h2>}
          <p data-testid="where-bonds-come-from">{source.text}</p>
          {source.left && !none ? <TestBondsButton statement={statement} look="link" /> : null}
          <BuyLink>{t.buy}</BuyLink>
        </section>
      }
    >
      <Document gap="gap-2.5">
        <Line label={t.kept} testId="kept-bonds">
          {bonds(statement.kept)}
        </Line>
        <Line label={t.wallet} testId="wallet-bonds">
          {bonds(statement.wallet)}
        </Line>
        <Hairline className="" />
        <Line label={t.worth} testId="bonds-worth">
          {money(statement.value)}
        </Line>
        <Link href={PLACE_PATH.yield} className={`-my-1.5 inline-flex min-h-11 w-fit items-center text-[14px] ${INLINE_LINK}`}>
          {copy.account.how}
        </Link>
      </Document>
    </Screen>
  );
}
