"use client";

import { useCopy } from "@/app/copy";
import { shownHave } from "./account-screen";
import { useFigures } from "./figures";
import { DeskReading, useWhole } from "./first-step";
import { Main, Screen, Title, Waiting } from "./parts";
import { useVisit } from "./use-statement";

/** What the figure of Home is made of: the figure itself, and under it whatever there is, line by line. */
export function HaveSheet() {
  return (
    <DeskReading>
      <Sum />
    </DeskReading>
  );
}

function Sum() {
  const { copy } = useCopy();
  const { money } = useFigures();
  const visit = useVisit();
  const { whole } = useWhole();
  if (visit === null || whole === null) return <Waiting />;
  const { statement, dollars, usdc, counted } = whole;
  const have = shownHave(whole.have);
  const { parts, title } = copy.money;
  const holdsUsdc = counted && usdc > 0n;
  return (
    <Screen intro={<Title>{copy.meta.have}</Title>}>
      <Main label={title} testId="have-total" tone={have < 0n ? "text-danger" : ""}>
        {money(have)}
      </Main>
      <div className="flex flex-col gap-4">
        <dl className="divide-y divide-line">
          <Part testId="have-bonds" name={parts.bonds} figure={money(statement.value)} />
          {holdsUsdc ? <Part testId="have-usdc" name={parts.usdc} figure={money(usdc)} /> : null}
          {dollars > 0n ? <Part testId="have-dollars" name={parts.dollars} figure={money(dollars)} /> : null}
          {statement.owed > 0n ? <Part testId="have-owed" name={parts.owed} figure={money(-statement.owed)} tone="text-danger" /> : null}
        </dl>
        {holdsUsdc ? (
          <p className="text-note leading-[1.4] text-muted" data-testid="have-usdc-note">
            {parts.usdcNote}
          </p>
        ) : null}
      </div>
    </Screen>
  );
}

const Part = ({ name, figure, testId, tone = "" }: { name: string; figure: string; testId: string; tone?: string }) => (
  <div data-testid={testId} className="flex min-h-[52px] items-center justify-between gap-3 text-body">
    <dt className="text-muted">{name}</dt>
    <dd className={`numeric whitespace-nowrap font-medium ${tone}`}>{figure}</dd>
  </div>
);
