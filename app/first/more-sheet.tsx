"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { ACTION_PATH } from "@/app/ui/frame";
import { useFollowing } from "@/app/ui/use-reading";
import { HowStrip } from "./how-strip";
import { reasonFor } from "./instead";
import { missingOf } from "./missing";
import { ButtonLink, Screen, Title, Waiting } from "./parts";
import { TestBondsButton, useBondSource } from "./test-bonds";
import { useVisit } from "./use-statement";

/** What is done less often: moving bonds between the wallet and Potosí, test bonds, and how the bonds earn. */
export function MoreSheet() {
  const { copy } = useCopy();
  const { client } = usePotosi();
  const visit = useVisit();
  const operations = useFollowing(async (reader, account) => (account === null ? null : reader.activityOf(account)));
  const source = useBondSource(operations.data?.items ?? null);
  if (visit === null || client === null) return <Waiting />;
  const missing = missingOf(visit);
  // An account with nothing has this button on the screen itself.
  const empty = visit.statement.bonds === 0n && visit.statement.owed === 0n;
  return (
    <Screen
      intro={<Title>{copy.account.more}</Title>}
      actions={
        <>
          {(["deposit", "withdraw"] as const).map((action) => {
            const lacks = missing[action];
            return lacks === null ? (
              <ButtonLink key={action} href={ACTION_PATH[action]} look="outlined" testId={`go-${action}`}>
                {copy.account.actions[action]}
              </ButtonLink>
            ) : (
              <div key={action} className="flex flex-col gap-1">
                <button type="button" aria-disabled="true" aria-describedby={`more-${action}`} data-testid={`go-${action}`} className="min-h-[50px] w-full cursor-default rounded-2xl bg-line/40 text-[15px] font-medium text-muted">
                  {copy.account.actions[action]}
                </button>
                <p id={`more-${action}`} data-testid={`go-${action}-why`} className="text-center text-[13px] text-muted">
                  {reasonFor(copy.instead, action, lacks, visit.statement).title}
                </p>
              </div>
            );
          })}
          {empty || !source.faucet ? null : (
            <>
              <TestBondsButton statement={visit.statement} look="outlined" disabled={!source.left} />
              {source.left ? null : <p className="text-center text-[13px] text-muted">{source.text}</p>}
            </>
          )}
          <ButtonLink href="/yield" look="outlined" testId="go-yield">
            {copy.account.how}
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
