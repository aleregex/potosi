"use client";

import Link from "next/link";
import { HomeOrders } from "@/app/cash/local-money";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { openThere } from "@/app/ui/places";
import { Glyph, Next, type IconName } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { capabilitiesOf, formatYearlyRate, pathStep, type FirstStep, type PathStep } from "@/lib/potosi";
import { OneProblem } from "./action-button";
import { CENT, useFigures } from "./figures";
import { DeskReading, FirstStepButton, useFirstStep, useWhole } from "./first-step";
import { missingOf } from "./missing";
import { OperationDays, OperationsLoading } from "./operations";
import { PlaceButton, PlaceFigure, PlaceScreen, type AtPlaceNow } from "./place-screen";
import type { SheetState } from "./sheet";

/** How many movements the place shows. The rest are in the full list. */
const LAST = 3;

/**
 * The next thing to do from Home, which has the one button in copper. An
 * account without bonds takes its first steps: test USDC, then buying bonds
 * with it, and free test bonds only where nobody sells any. After that,
 * sending while there are dollars, and borrowing while there are none. null
 * where there is no way to bonds from here, and until the USDC is read. On
 * mainnet it is the next step of the way through (lib/potosi/path.ts).
 */
function useNext({ visit, operations }: AtPlaceNow): { next: FirstStep | PathStep | "send" | null; usdc: bigint } {
  const { mode } = usePotosi();
  const { whole } = useWhole();
  const { ready, step, usdc } = useFirstStep(visit.statement, operations?.items ?? null);
  if (capabilitiesOf(mode).bondExchange) return { next: whole === null ? null : pathStep(visit.statement, whole.dollars, whole.usdc), usdc: whole?.usdc ?? 0n };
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
              <Onward now={now} />
              <TestMoney now={now} />
            </div>
          ),
          after: (
            <div className="flex flex-col gap-6">
              <HomeOrders />
              <Movements now={now} />
            </div>
          ),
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
  const { next, usdc } = useNext(now);
  const { mode } = usePotosi();
  const { visit, sheet } = now;
  // On mainnet USDC can be sent too, to a bank.
  const sends = visit.account.balances.ptsi >= CENT || (capabilitiesOf(mode).ptsiExchange && usdc >= CENT);
  return (
    <>
      <PlaceButton sheet={sheet} path="/send" testId="go-send" main={next === "send"} lacks={sends ? null : copy.account.lacks.dollars}>
        <Glyph name="send" />
        {copy.money.send}
      </PlaceButton>
      <PlaceButton sheet={sheet} path="/receive" testId="go-receive" main={next === "receive"}>
        <Glyph name="receive" />
        {copy.money.receive}
      </PlaceButton>
    </>
  );
}

/**
 * A card that is a way to another place, all of it: its drawing in a square,
 * its name, one line of what there is, and the arrow. `opens`: it is the next
 * thing to do, so it is the one thing in copper here, its line says what to
 * do, and that opens over the place it leads to, or over this one with `here`.
 */
function Card({ href, testId, icon, title, text, opens, here }: { href: string; testId: string; icon: IconName; title: string; text: string; opens?: string; here?: SheetState }) {
  const next = opens !== undefined;
  const look = `flex w-full items-center gap-3 p-3 text-left outline-offset-[-3px] ${next ? "hover:bg-primary/15" : "hover:bg-desk"}`;
  const inside = (
    <>
      <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center ${next ? "text-primary" : "text-ink"}`}>
        <Glyph name={icon} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span role="heading" aria-level={2} className="text-body font-semibold leading-tight">
          {title}
        </span>
        <span data-testid={`${testId}-text`} className={`truncate text-small leading-[1.4] ${next ? "font-medium text-ink" : "text-muted"}`}>
          {text}
        </span>
      </span>
      <Next className={next ? "text-primary" : "text-muted"} />
    </>
  );
  return (
    <section data-testid={testId} data-next={next || undefined} className={`relative border ${next ? "border-primary bg-primary/10" : "border-edge bg-surface"}`}>
      {/* The border breathes, slowly, and only where motion is welcome. */}
      {next ? <span aria-hidden="true" className="pointer-events-none absolute -inset-px border-2 border-primary motion-safe:animate-pulse motion-safe:[animation-duration:3s]" /> : null}
      {here !== undefined && next ? (
        <button type="button" data-testid={`${testId}-link`} aria-haspopup="dialog" onClick={(event) => here.show(opens, event.currentTarget)} className={look}>
          {inside}
        </button>
      ) : (
        <Link href={href} data-testid={`${testId}-link`} onClick={next ? () => openThere(href, opens) : undefined} className={look}>
          {inside}
        </Link>
      )}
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
  // An account that the issuer stopped cannot buy: then the card only leads to Earn.
  const buys = next === "buy" && missingOf(now.visit).deposit !== "stopped";
  // One line: there is USDC to buy bonds with, what they are worth, or what they earn.
  const locks = next === "deposit" && missingOf(now.visit).deposit === null;
  const text = locks ? fill(copy.exchange.home.lock, { value: money(statement.value - statement.keptValue) }) : buys ? fill(t.buy, { usdc: typed.usdc(usdc) }) : statement.bonds > 0n ? fill(t.some, { value: money(statement.value), rate }) : fill(t.none, { rate });
  return <Card href="/bonds" testId="home-earn" icon="yield" title={t.title} text={text} opens={buys ? "/buy" : locks ? "/deposit" : undefined} />;
}

/** On mainnet, once there are dollars to take out: into USDC, and USDC to a bank. Both open over the home. */
function Onward({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { next, usdc } = useNext(now);
  const { money, typed } = useFigures();
  const t = copy.exchange;
  if (next === "convert") return <Card here={now.sheet} href="/account" testId="home-convert" icon="get" title={t.to_usdc.title} text={fill(t.home.convert, { amount: money(now.visit.account.balances.ptsi) })} opens="/convert" />;
  if (next === "bank") return <Card here={now.sheet} href="/account" testId="home-bank" icon="send" title={t.home.bank} text={fill(t.home.ready, { usdc: typed.usdc(usdc) })} opens="/send/local" />;
  return null;
}

function Borrow({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { next } = useNext(now);
  const { visit } = now;
  const { money } = useFigures();
  const { bonds, owed, available, limit } = visit.statement;
  const t = copy.money.borrow;
  const room = available >= CENT ? money(available) : null;
  // Borrowing is done on Loan: the card goes there, and the form opens over that place.
  const gets = next === "borrow" && missingOf(visit).get === null && room !== null;
  const owes = [fill(t.owed, { owed: money(owed) }), ...(room === null ? [] : [fill(gets ? t.getMore : t.more, { amount: room })])].join(" · ");
  // With no price to lend at, or an account that was stopped, there is no amount to say.
  const text = owed > 0n ? owes : bonds === 0n ? t.first : limit === 0n ? copy.account.lacks.later : fill(gets ? t.get : t.upTo, { amount: money(available) });
  return <Card href="/loan" testId="home-borrow" icon="get" title={t.title} text={text} opens={gets ? "/get" : undefined} />;
}

/** Under the two cards, only while the account has nothing: the test money to begin with, which is then the one thing in copper. Free test bonds stand in for it where nobody sells any. */
function TestMoney({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { next, usdc } = useNext(now);
  if (next !== "usdc" && next !== "testBonds") return null;
  return (
    <div data-testid="test-money" className="flex flex-col gap-1.5">
      <OneProblem>
        <FirstStepButton step={next} visit={now.visit} usdc={usdc} />
      </OneProblem>
      <p className="text-center text-note leading-[1.35] text-muted">{copy.money.testMoney}</p>
    </div>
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
