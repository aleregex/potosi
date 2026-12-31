"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { Glyph, Next, type IconName } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { formatYearlyRate, type FirstStep } from "@/lib/potosi";
import { OneProblem } from "./action-button";
import { CENT, useFigures } from "./figures";
import { DeskReading, FirstStepButton, useFirstStep, useWhole } from "./first-step";
import { missingOf } from "./missing";
import { OperationDays, OperationsLoading } from "./operations";
import { PlaceButton, PlaceFigure, PlaceScreen, PlaceWay, type AtPlaceNow } from "./place-screen";

/** How many movements the place shows. The rest are in the full list. */
const LAST = 3;

/**
 * The next thing to do from Home, which has the one button in copper. An
 * account without bonds takes its first steps: test USDC, then buying bonds
 * with it, and free test bonds only where nobody sells any. After that,
 * sending while there are dollars, and borrowing while there are none. null
 * where there is no way to bonds from here, and until the USDC is read.
 */
function useNext({ visit, operations }: AtPlaceNow): { next: FirstStep | "send" | "borrow" | null; usdc: bigint } {
  const { ready, step, usdc } = useFirstStep(visit.statement, operations?.items ?? null);
  const none = visit.statement.bonds === 0n;
  const after = visit.account.balances.ptsi >= CENT ? "send" : none ? null : "borrow";
  return { next: !ready ? null : (step ?? after), usdc };
}

/** Home, where everybody arrives: one figure with everything in it, sending and receiving, the ways to the other two places, and what the account did. */
export function AccountScreen() {
  const { copy } = useCopy();
  return (
    <DeskReading>
      <PlaceScreen path="/account">
        {(now) => ({
          figure: <Have now={now} />,
          buttons: <Buttons now={now} />,
          quiet: (
            <div className="mt-1 flex flex-col gap-2">
              <Earn now={now} />
              <Borrow now={now} />
            </div>
          ),
          after: <Movements now={now} />,
          how: { path: "/how", testId: "home-how", text: copy.account.strip.title },
          narrow: true,
        })}
      </PlaceScreen>
    </DeskReading>
  );
}

/** The one figure: bonds, test USDC and dollars, less what is owed. What it is made of is in a sheet, so this never gains a line. */
function Have({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { money } = useFigures();
  const { whole } = useWhole();
  // Until the USDC is read there is no sum to say: a figure that then jumped would be a wrong one first.
  if (whole === null) return <PlaceFigure now={now} title={copy.money.title} testId="held-reading" figure={"\u00a0"} />;
  const have = shownHave(whole.have);
  return <PlaceFigure now={now} title={copy.money.title} opens="/have" testId="held" figure={money(have)} under={have < 0n} />;
}

/** Less than a cent under zero is written as zero: "-$0.00" says nothing. */
export const shownHave = (have: bigint): bigint => (have < 0n && have > -CENT ? 0n : have);

function Buttons({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { next } = useNext(now);
  const { visit, sheet } = now;
  return (
    <>
      <PlaceButton sheet={sheet} path="/send" testId="go-send" main={next === "send"} lacks={visit.account.balances.ptsi < CENT ? copy.account.lacks.dollars : null}>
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

/** A card that is a way to another place, all of it: its drawing in a square, its name, one line of what there is, and the arrow. A button goes under the link, not in it. */
function Card({ href, testId, icon, title, text, children }: { href: string; testId: string; icon: IconName; title: string; text: string; children?: ReactNode }) {
  return (
    <section data-testid={testId} className="border border-edge bg-surface">
      <Link href={href} data-testid={`${testId}-link`} className="flex items-center gap-3 p-3 outline-offset-[-3px] hover:bg-desk">
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center border border-edge bg-desk">
          <Glyph name={icon} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span role="heading" aria-level={2} className="text-body font-semibold leading-tight">
            {title}
          </span>
          <span data-testid={`${testId}-text`} className="truncate text-small leading-[1.4] text-muted">
            {text}
          </span>
        </span>
        <Next className="text-muted" />
      </Link>
      {children === undefined ? null : <div className="px-3 pb-3">{children}</div>}
    </section>
  );
}

function Earn({ now }: { now: AtPlaceNow }) {
  const { copy, locale } = useCopy();
  const { money, typed } = useFigures();
  const { statement, price } = now.visit;
  const { next, usdc } = useNext(now);
  const t = copy.money.earn;
  const rate = formatYearlyRate(price.accrual.ratePerDay, locale);
  // The next step in one line: bonds earn, there is USDC to buy them with, or what they are worth.
  const text = statement.bonds > 0n ? fill(t.some, { value: money(statement.value), rate }) : next === "buy" ? fill(t.ready, { usdc: typed.usdc(usdc) }) : fill(t.none, { rate });
  return (
    <Card href="/bonds" testId="home-earn" icon="yield" title={t.title} text={text}>
      {next === "usdc" || next === "buy" || next === "testBonds" ? (
        <OneProblem>
          <FirstStepButton step={next} visit={now.visit} usdc={usdc} buyId="home-buy" />
        </OneProblem>
      ) : undefined}
    </Card>
  );
}

function Borrow({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { next } = useNext(now);
  const { visit } = now;
  const { get } = missingOf(visit);
  const { money } = useFigures();
  const { bonds, owed, available, limit } = visit.statement;
  const t = copy.money.borrow;
  const room = available >= CENT ? money(available) : null;
  const owes = [fill(t.owed, { owed: money(owed) }), ...(room === null ? [] : [fill(t.more, { amount: room })])].join(" · ");
  // With no price to lend at, or an account that was stopped, there is no amount to say.
  const text = owed > 0n ? owes : bonds === 0n ? t.first : limit === 0n ? copy.account.lacks.later : fill(t.upTo, { amount: money(available) });
  return (
    <Card href="/loan" testId="home-borrow" icon="get" title={t.title} text={text}>
      {next === "borrow" ? (
        // Borrowing is done on Loan: the button goes there, and its form opens over that place.
        <PlaceWay place="/loan" opens="/get" testId="home-get" lacks={get === null ? null : get === "deposit" ? copy.account.lacks.bonds : copy.account.lacks.later}>
          <Glyph name="get" />
          {owed > 0n ? copy.loan.more : copy.loan.get}
        </PlaceWay>
      ) : undefined}
    </Card>
  );
}

function Movements({ now: { sheet, operations, unread } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const t = copy.money;
  return (
    <section data-testid="operations" className="flex flex-col gap-2">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h2 className="text-lead font-semibold">{t.movements}</h2>
        {operations !== null && operations.items.length > LAST ? (
          <Link href="/movements" data-testid="operations-all" className="-mr-1 flex min-h-9 items-center gap-1 px-1 text-small font-medium text-muted hover:text-ink">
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
        <p className="border border-edge bg-surface p-3 text-small leading-[1.45] text-muted" data-testid="activity-empty">
          {copy.account.noneYet}
        </p>
      ) : (
        <OperationDays items={operations.items.slice(0, LAST)} now={operations.now} open={({ hash }, from) => sheet.show(`/receipt/${hash}`, from)} />
      )}
    </section>
  );
}
