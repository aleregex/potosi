"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { Glyph, Next } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { formatYearlyRate } from "@/lib/potosi";
import { OneProblem } from "./action-button";
import { CENT, useFigures } from "./figures";
import { OperationDays, OperationsLoading } from "./operations";
import { PlaceButton, PlaceFigure, PlaceScreen, type AtPlaceNow } from "./place-screen";
import { TestBondsButton, useBondSource } from "./test-bonds";

/** How many movements the place shows. The rest are in the full list. */
export const LAST = 20;

/** Home, where everybody arrives: one figure with everything in it, sending and receiving, the ways to the other two places, and what the account did. */
export function AccountScreen() {
  return (
    <PlaceScreen path="/account">
      {(now) => ({
        figure: <Have now={now} />,
        buttons: <Buttons now={now} />,
        quiet: (
          <div className="mt-2 flex flex-col gap-2.5">
            <Earn now={now} />
            <Borrow now={now} />
          </div>
        ),
        after: <Movements now={now} />,
        narrow: true,
      })}
    </PlaceScreen>
  );
}

/** The one figure. What it is made of is in a sheet, so this never gains a line. */
function Have({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { money } = useFigures();
  const have = shownHave(now.visit.statement.have);
  return <PlaceFigure now={now} title={copy.money.title} opens="/have" testId="held" figure={money(have)} under={have < 0n} />;
}

/** Less than a cent under zero is written as zero: "-$0.00" says nothing. */
export const shownHave = (have: bigint): bigint => (have < 0n && have > -CENT ? 0n : have);

function Buttons({ now: { visit, sheet } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  return (
    <>
      <PlaceButton sheet={sheet} path="/send" testId="go-send" lacks={visit.account.balances.ptsi < CENT ? copy.account.lacks.dollars : null}>
        <Glyph name="send" />
        {copy.money.send}
      </PlaceButton>
      <PlaceButton sheet={sheet} path="/receive" testId="go-receive">
        <Glyph name="receive" />
        {copy.money.receive}
      </PlaceButton>
    </>
  );
}

/** A card that is a way to another place, all of it. Without `href` it leads nowhere yet. A button goes under the link, not in it. */
function Card({ href, testId, title, text, children }: { href?: string; testId: string; title: string; text: string; children?: ReactNode }) {
  const words = (
    <>
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-lead font-semibold">{title}</h2>
        <p data-testid={`${testId}-text`} className="text-body leading-[1.4] text-muted">
          {text}
        </p>
      </div>
      {href === undefined ? null : <Next className="text-muted" />}
    </>
  );
  const shape = "flex items-center justify-between gap-3 p-4";
  return (
    <section data-testid={testId} className="border border-edge bg-surface">
      {href === undefined ? (
        <div className={shape}>{words}</div>
      ) : (
        <Link href={href} data-testid={`${testId}-link`} className={`${shape} outline-offset-[-3px] hover:bg-desk`}>
          {words}
        </Link>
      )}
      {children === undefined ? null : <div className="px-4 pb-4">{children}</div>}
    </section>
  );
}

function Earn({ now: { visit, operations } }: { now: AtPlaceNow }) {
  const { copy, locale } = useCopy();
  const { money } = useFigures();
  const { statement, price } = visit;
  const { left } = useBondSource(operations?.items ?? null);
  const t = copy.money.earn;
  const rate = formatYearlyRate(price.accrual.ratePerDay, locale);
  const none = statement.bonds === 0n;
  return (
    <Card href="/bonds" testId="home-earn" title={t.title} text={none ? fill(t.none, { rate }) : fill(t.some, { value: money(statement.value), rate })}>
      {none && left ? (
        <OneProblem>
          <TestBondsButton statement={statement} look="solid" />
        </OneProblem>
      ) : undefined}
    </Card>
  );
}

function Borrow({ now: { visit } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { money } = useFigures();
  const { bonds, owed, available, limit } = visit.statement;
  const t = copy.money.borrow;
  const room = available >= CENT ? money(available) : null;
  const owes = [fill(t.owed, { owed: money(owed) }), ...(room === null ? [] : [fill(t.more, { amount: room })])].join(" · ");
  // With no price to lend at, or an account that was stopped, there is no amount to say.
  const text = owed > 0n ? owes : bonds === 0n ? t.first : limit === 0n ? copy.account.lacks.later : fill(t.upTo, { amount: money(available) });
  return <Card href={owed === 0n && bonds === 0n ? undefined : "/loan"} testId="home-borrow" title={t.title} text={text} />;
}

function Movements({ now: { sheet, operations, unread } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const t = copy.money;
  return (
    <section data-testid="operations" className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="text-lead font-semibold">{t.movements}</h2>
        {operations !== null && operations.items.length > LAST ? (
          <Link href="/movements" data-testid="operations-all" className="-mr-2 flex min-h-11 items-center gap-2 px-2 text-small font-medium hover:text-muted">
            {t.all}
            <Next />
          </Link>
        ) : null}
      </div>
      {operations === null ? (
        unread ? (
          <p className="text-body text-muted">{copy.account.noOperations}</p>
        ) : (
          <OperationsLoading />
        )
      ) : operations.items.length === 0 ? (
        <p className="border border-edge bg-surface p-4 text-small leading-[1.45] text-muted" data-testid="activity-empty">
          {copy.account.noneYet}
        </p>
      ) : (
        <OperationDays items={operations.items.slice(0, LAST)} now={operations.now} open={({ hash }, from) => sheet.show(`/receipt/${hash}`, from)} />
      )}
    </section>
  );
}
