"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { ACTION_PATH } from "@/app/ui/frame";
import { useFollowing } from "@/app/ui/use-reading";
import { HowStrip } from "./how-strip";
import { ButtonLink, Screen, Title, Waiting } from "./parts";
import { TestBondsButton, useBondSource } from "./test-bonds";
import { useVisit } from "./use-statement";

/** What is done less often: moving bonds between the wallet and Potosí, test bonds, how the bonds earn, and the way out when prices fail. */
export function MoreSheet() {
  const { copy } = useCopy();
  const { client } = usePotosi();
  const visit = useVisit();
  const operations = useFollowing(async (reader, account) => (account === null ? null : reader.activityOf(account)));
  const source = useBondSource(operations.data?.items ?? null);
  if (visit === null || client === null) return <Waiting />;
  // An account with nothing has this button on the screen itself.
  const empty = visit.statement.bonds === 0n && visit.statement.owed === 0n;
  return (
    <Screen
      intro={<Title>{copy.account.more}</Title>}
      actions={
        <>
          {(["deposit", "withdraw"] as const).map((action) => (
            <ButtonLink key={action} href={ACTION_PATH[action]} look="outlined" testId={`go-${action}`}>
              {copy.account.actions[action]}
            </ButtonLink>
          ))}
          {empty || !source.faucet ? null : (
            <>
              <TestBondsButton statement={visit.statement} look="outlined" disabled={!source.left} />
              {source.left ? null : <p className="text-center text-[13px] text-muted">{source.text}</p>}
            </>
          )}
          <ButtonLink href="/yield" look="outlined" testId="go-yield">
            {copy.account.how}
          </ButtonLink>
          <ButtonLink href="/exit" look="quiet" testId="go-exit">
            {copy.exit.title}
          </ButtonLink>
        </>
      }
    />
  );
}

/** What Potosí is, in three drawings. */
export function HowSheet() {
  const { copy } = useCopy();
  return (
    <Screen
      intro={<Title>{copy.account.strip.title}</Title>}
      actions={
        <ButtonLink href="/yield" look="outlined">
          {copy.account.how}
        </ButtonLink>
      }
    >
      <HowStrip across={false} />
    </Screen>
  );
}
