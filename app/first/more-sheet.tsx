"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { ACTION_PATH } from "@/app/ui/frame";
import { Glyph, Next, type IconName } from "@/app/ui/icons";
import { useFollowing } from "@/app/ui/use-reading";
import { HowStrip } from "./how-strip";
import { ButtonLink, Screen, Title, Waiting } from "./parts";
import { TestBondsButton, useBondSource } from "./test-bonds";
import { useVisit } from "./use-statement";

/** What is done less often, by how often it is: test bonds, moving bonds between the wallet and Potosí, how the bonds earn, and the way out when prices fail. */
export function MoreSheet() {
  const { copy } = useCopy();
  const { client } = usePotosi();
  const visit = useVisit();
  const operations = useFollowing(async (reader, account) => (account === null ? null : reader.activityOf(account)));
  const source = useBondSource(operations.data?.items ?? null);
  if (visit === null || client === null) return <Waiting />;
  // An account with nothing has this button on the screen itself.
  const empty = visit.statement.bonds === 0n && visit.statement.owed === 0n;
  const hints = copy.account.hints;
  return (
    <Screen
      intro={<Title>{copy.account.more}</Title>}
      actions={
        <>
          <div className="divide-y divide-line border border-edge">
            {empty || !source.faucet ? null : (
              <TestBondsButton statement={visit.statement} look="row" disabled={!source.left} tell>
                {(name) => <Choice icon="bonds" name={name} hint={source.text} leads />}
              </TestBondsButton>
            )}
            {(["deposit", "withdraw"] as const).map((action) => (
              <ButtonLink key={action} href={ACTION_PATH[action]} look="row" testId={`go-${action}`}>
                <Choice icon={action} name={copy.account.actions[action]} hint={hints[action]} leads />
              </ButtonLink>
            ))}
            <ButtonLink href="/yield" look="row" testId="go-yield">
              <Choice icon="yield" name={copy.account.how} hint={hints.yield} leads />
            </ButtonLink>
          </div>
          {/* The last resort stands apart: a dashed box, with no colour of alarm. */}
          <div className="mt-1.5 border border-dashed border-edge">
            <ButtonLink href="/exit" look="row" testId="go-exit">
              <Choice icon="exit" name={copy.exit.title} hint={hints.exit} leads />
            </ButtonLink>
          </div>
        </>
      }
    />
  );
}

/** One row of a list of ways: a drawing, what it does and when it is for. */
export function Choice({ icon, name, hint, leads = false }: { icon: IconName; name: string; hint?: string; leads?: boolean }) {
  return (
    <>
      <Glyph name={icon} className="size-6" />
      <span className="min-w-0 flex-1 leading-[1.3]">
        {name}
        {hint === undefined ? null : <span className="block text-note font-normal text-muted">{hint}</span>}
      </span>
      {leads ? <Next className="text-muted" /> : null}
    </>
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
      <HowStrip />
    </Screen>
  );
}
