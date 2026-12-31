"use client";

import { useCopy } from "@/app/copy";
import { ACTION_PATH } from "@/app/ui/frame";
import { useFigures } from "./figures";
import { Choice } from "./how-sheet";
import { ButtonLink, Line, Screen, Title, Waiting } from "./parts";
import { useVisit } from "./use-statement";

/** Bonds set aside or released by hand. Borrowing, giving back and selling already do it, so the one way here is a quiet line of the loan. */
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
              <Choice icon={action} name={copy.account.actions[action]} hint={t[action]} />
            </ButtonLink>
          ))}
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        <Line label={copy.receipt.kept} testId="kept-bonds">
          {bonds(visit.statement.kept)}
        </Line>
        <Line label={copy.receipt.inWallet} testId="wallet-bonds">
          {bonds(visit.statement.wallet)}
        </Line>
      </div>
    </Screen>
  );
}
