"use client";

import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { Glyph } from "@/app/ui/icons";
import { addressEnds } from "@/lib/potosi";
import { shownHave } from "./account-screen";
import { BUTTON } from "./action-button";
import { useFigures } from "./figures";
import { DeskReading, useWhole } from "./first-step";
import { Rows, Screen, Title, Waiting } from "./parts";
import { useCopied } from "./use-copied";
import { useVisit } from "./use-statement";

/** What the figure of Home is made of, line by line, and the address of the account. */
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
  return (
    <Screen intro={<Title>{copy.meta.have}</Title>}>
      <div className="flex flex-col gap-4">
        <Rows as="dl">
          <Part testId="have-bonds" name={parts.bonds} figure={money(statement.value)} />
          {counted ? <Part testId="have-usdc" sign="+" name={parts.usdc} figure={money(usdc)} /> : null}
          <Part testId="have-dollars" sign="+" name={parts.dollars} figure={money(dollars)} />
          <Part testId="have-owed" sign="−" name={parts.owed} figure={money(statement.owed)} />
          <Part testId="have-total" sign="=" name={title} figure={money(have)} tone={have < 0n ? "text-danger" : ""} total />
        </Rows>
        {counted ? (
          <p className="text-note leading-[1.4] text-muted" data-testid="have-usdc-note">
            {parts.usdcNote}
          </p>
        ) : null}
      </div>
      <Address address={visit.account.address} />
    </Screen>
  );
}

const Part = ({ sign, name, figure, testId, tone = "", total = false }: { sign?: ReactNode; name: string; figure: string; testId: string; tone?: string; total?: boolean }) => (
  <div data-testid={testId} className={`flex gap-2 ${total ? "bg-desk text-lead font-semibold" : "text-body"}`}>
    <span aria-hidden="true" className="numeric w-4 shrink-0 text-muted">
      {sign}
    </span>
    <dt className="flex-1">{name}</dt>
    <dd className={`numeric whitespace-nowrap ${tone}`}>{figure}</dd>
  </div>
);

/** The two ends of the address, with a button that copies all of it. Where the browser refuses, all of it is shown to copy by hand. */
function Address({ address }: { address: string }) {
  const { copy } = useCopy();
  const { state, copyIt, whole } = useCopied<HTMLSpanElement>(address);
  const t = copy.receive;
  const done = state === "copied";
  return (
    <section data-testid="have-address" className="flex flex-col gap-1.5">
      <h3 className="text-small font-semibold text-muted">{copy.money.address}</h3>
      <div className="flex items-center justify-between gap-3 border border-line py-1 pl-4 pr-1">
        <span ref={whole} title={address} className="code min-w-0 select-text break-all">
          {state === "byHand" ? address : addressEnds(address)}
        </span>
        <button type="button" data-testid="have-copy" aria-label={done ? t.copied : t.copy} onClick={() => void copyIt()} className={`flex shrink-0 items-center gap-2 ${BUTTON.quiet}`}>
          <Glyph name={done ? "check" : "copy"} className="size-4" />
          <span aria-live="polite">{done ? t.copied : copy.money.copy}</span>
        </button>
      </div>
      {state === "byHand" ? (
        <p role="status" className="text-small text-muted">
          {t.byHand}
        </p>
      ) : null}
    </section>
  );
}
