"use client";

import { useCopy } from "@/app/copy";
import { ACTION_PATH } from "@/app/ui/frame";
import { useFigures } from "./figures";
import { Choice } from "./how-sheet";
import { ButtonLink, Line, Screen, Title, Waiting } from "./parts";
import { useVisit } from "./use-statement";

/** Bonds locked or unlocked by hand. Borrowing, giving back and selling already do it, so the one way here is a row of a loan that is owed. */
export function AdjustSheet() {
  const { copy } = useCopy();
  const { bonds } = useFigures();
  const visit = useVisit();
  if (visit === null) return <Waiting />;
  const t = copy.adjust;
  return (
    <Screen
      intro={
        <>
          <Title>{t.title}</Title>
          <p className="text-body leading-[1.45] text-muted">{t.text}</p>
        </>
      }
      actions={
        <div className="divide-y divide-line border border-edge">
          {(["deposit", "withdraw"] as const).map((action) => (
            <ButtonLink key={action} href={ACTION_PATH[action]} look="row" testId={`go-${action}`}>
              <Choice icon={action} name={t[action].name} hint={t[action].hint} />
            </ButtonLink>
          ))}
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        <Line label={t.locked} testId="kept-bonds">
          {bonds(visit.statement.kept)}
        </Line>
        <Line label={t.unused} testId="wallet-bonds">
          {bonds(visit.statement.wallet)}
        </Line>
      </div>
    </Screen>
  );
}
