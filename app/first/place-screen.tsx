"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Glyph, Next } from "@/app/ui/icons";
import { openThere, takeOpening, useRoom } from "@/app/ui/places";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { capabilitiesOf, type ActivityFeed } from "@/lib/potosi";
import { AccountSheet, useAccountSheet } from "./account-sheet";
import { BANNER, BUTTON, BUTTON_SHAPE, OneProblem } from "./action-button";
import { Info } from "./info";
import { missingOf } from "./missing";
import { Block, INLINE_LINK, Page, Waiting } from "./parts";
import { PendingLine } from "./pending";
import { PriceMessage, usePriceRefresh } from "./price-refresh";
import type { SheetState } from "./sheet";
import { StatusLine } from "./status-line";
import { useVisit, type Visit } from "./use-statement";

/** What a place is drawn from. */
export interface AtPlaceNow {
  visit: Visit;
  sheet: SheetState;
  /** The operations of the account: null while they are read, and `unread` when they could not be. */
  operations: ActivityFeed | null;
  unread: boolean;
  /** New prices are on their way. */
  updating: boolean;
}

interface Parts {
  /** The one large figure and what goes with it. */
  figure: ReactNode;
  /** It already says that there is no price, so the notice over it does not. */
  saysPrice?: boolean;
  /** One or two buttons, side by side. `stacked`: with names too long for that on a phone. */
  buttons: ReactNode;
  stacked?: boolean;
  /** A quiet line under them. */
  quiet?: ReactNode;
  /** A document between the figure and the buttons; at the right where the window is wide. `fills`: on a phone it takes the height that is left, so that the buttons end right over the bar. */
  document?: ReactNode;
  fills?: boolean;
  /** What comes after the buttons on a phone, and at the right where the window is wide. */
  after?: ReactNode;
  /** The way to how the place works, in few words: a small link at the right end of the title's row, which opens a sheet. A place that has it elsewhere gives none. */
  how?: How;
  /** Where the window is wide the two columns stand closer, 960px in all. */
  narrow?: boolean;
}

interface How {
  path: string;
  testId: string;
  text: string;
}

const HowContext = createContext<How | undefined>(undefined);

/** 95px are the header with the space around it, and 16 the gap before the bar. */
const FIRST_VIEW = "max-lg:min-h-[min(100svh-var(--bar)-var(--band)-95px-16px,820px)]";
const RIGHT = "min-w-0 lg:col-start-2 lg:row-span-3 lg:row-start-1";

/**
 * The frame that the three places share: one large figure, two buttons at most,
 * and one document. On a phone it is one column; where the window is wide the
 * document stands at the right of the rest. Every operation opens over it.
 */
export function PlaceScreen({ path, children }: { path: string; children: (now: AtPlaceNow) => Parts }) {
  useRoom(path);
  const visit = useVisit();
  const { data, failed } = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  const sheet = useAccountSheet(path);
  const refresh = usePriceRefresh();
  // A button of another place led here to open something: it opens here, once the account is read.
  const show = useRef(sheet.show);
  useEffect(() => {
    show.current = sheet.show;
  });
  const ready = visit !== null;
  useEffect(() => {
    if (!ready) return;
    const asked = takeOpening(path);
    if (asked !== null) show.current(asked);
  }, [path, ready]);
  if (visit === null) return <Reading />;
  const updating = refresh.state === "updating";
  const { figure, saysPrice = false, document, fills = false, buttons, stacked = false, quiet, after, how, narrow = false } = children({ visit, sheet, operations: data, unread: failed, updating });
  return (
    <HowContext.Provider value={how}>
      <Page>
        <main className={`flex flex-1 flex-col gap-4 lg:grid lg:flex-none lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-y-4 lg:pt-3 ${narrow ? "lg:mx-auto lg:w-full lg:max-w-[960px] lg:gap-x-10" : "lg:gap-x-14"}`}>
          <div data-testid="first-view" className={`flex flex-col gap-3 lg:contents [--band:33px] ${fills ? FIRST_VIEW : ""}`}>
            <div className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-start-1">
              {updating ? <PriceMessage {...refresh} at="room" /> : null}
              <div className="flex flex-col gap-3 empty:hidden">
                {updating ? null : <PriceMessage {...refresh} at="room" />}
                <NotNow visit={visit} priceToo={!updating && !saysPrice} />
              </div>
              {figure}
            </div>
            {document === undefined ? null : <div className={`${RIGHT} flex flex-col ${fills ? "max-lg:flex-1" : ""}`}>{document}</div>}
            <div className="flex min-w-0 flex-col gap-2 lg:col-start-1 lg:row-start-2 lg:max-w-[440px]">
              <div data-testid="main-buttons">
                <OneProblem>
                  <div className={`grid auto-cols-fr gap-2.5 ${stacked ? "lg:[&:has(>:nth-child(2))]:grid-cols-2" : "[&:has(>:nth-child(2))]:grid-cols-2"}`}>{buttons}</div>
                </OneProblem>
              </div>
              {quiet}
            </div>
          </div>
          {after === undefined ? null : <div className={RIGHT}>{after}</div>}
        </main>
      </Page>
      <AccountSheet state={sheet} />
    </HowContext.Provider>
  );
}

/** The shape of a place while the account is read. */
function Reading() {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  return (
    <Waiting
      blocks={
        <>
          <div className="flex flex-col gap-3 border border-edge bg-surface p-4">
            <Block className="h-5 w-1/3" />
            <Block className="h-60 w-full" />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <Block className="h-[50px]" />
            <Block className="h-[50px]" />
          </div>
        </>
      }
    >
      <p className="text-small leading-[1.45] text-muted" data-testid="account-about">
        {copy.account.about}
        {!capabilitiesOf(mode).tools ? null : <>{" "}
        <Link href="/proof" className={INLINE_LINK}>
          {copy.enter.proof}
        </Link>
        {". "}
        <Link href="/accounts" className={INLINE_LINK}>
          {copy.accounts.link}
        </Link>
        .</>}
      </p>
    </Waiting>
  );
}

/** What goes on elsewhere, in the corner of the first line, where it moves nothing: an operation whose sheet was put away, or one that was sent before the page was loaded again. */
function OnItsWay({ visit, sheet }: { visit: Visit; sheet: SheetState }) {
  const { copy } = useCopy();
  if (sheet.away) {
    return (
      <StatusLine testId="running" pressId="running-show" onPress={(from) => sheet.show("", from)}>
        {copy.pending.running}
      </StatusLine>
    );
  }
  // An open sheet looks for the operation itself.
  return sheet.view === null ? <PendingLine visit={visit} open={sheet.show} /> : null;
}

/** What stands in the way from outside the account. `priceToo`: also that there is no price, which is not said while new ones are on their way. */
function NotNow({ visit, priceToo }: { visit: Visit; priceToo: boolean }) {
  const { copy } = useCopy();
  const missing = missingOf(visit);
  const t = copy.account.notNow;
  const why = missing.deposit === "stopped" ? t.stopped : missing.get === "price" && priceToo ? t.price : null;
  return why === null ? null : (
    <p className={BANNER} data-testid="not-now">
      {why}
    </p>
  );
}

interface Heading {
  now: AtPlaceNow;
  title: string;
  /** Behind the button beside the title. */
  about?: ReactNode;
  /** Instead of `about`: the sheet that the button and the figure itself open. */
  opens?: string;
  testId: string;
}

function PlaceHeading({ now: { visit, sheet }, title, about, opens, testId, children }: Heading & { children: ReactNode }) {
  const { copy } = useCopy();
  const how = useContext(HowContext);
  return (
    <section data-testid="certificate" className="flex flex-col gap-1.5">
      <div className="relative flex min-h-9 flex-wrap items-center justify-between gap-x-1">
        <div className="flex min-w-0 items-center">
          <h1 className="text-body font-medium text-muted">{title}</h1>
          {opens === undefined ? null : (
            <button type="button" data-testid={`${testId}-info`} aria-haspopup="dialog" aria-label={fill(copy.common.info, { what: title })} onClick={(event) => sheet.show(opens, event.currentTarget)} className="-my-3 -mr-1 grid h-11 w-9 shrink-0 place-items-center text-muted hover:text-ink">
              <Glyph name="how" className="size-[18px]" />
            </button>
          )}
          {about === undefined ? null : (
            <Info about={title} testId={`${testId}-info`} side="below">
              {about}
            </Info>
          )}
        </div>
        <div className="ml-auto flex min-w-0 items-center gap-2">
          <OnItsWay visit={visit} sheet={sheet} />
          {how === undefined ? null : (
            <button type="button" data-testid={how.testId} aria-haspopup="dialog" onClick={(event) => sheet.show(how.path, event.currentTarget)} className="ml-auto flex min-h-9 shrink-0 items-center gap-0.5 whitespace-nowrap text-small font-medium text-muted hover:text-ink">
              {how.text}
              <Next />
            </button>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

/** What the place is about, in one large figure with its cents smaller. A screen reader hears it whole. `under`: the figure is under zero, and in red. */
export function PlaceFigure({ children, figure, under = false, ...heading }: Heading & { figure: string; under?: boolean; children?: ReactNode }) {
  const [, whole, cents] = /^(.*)([.,]\d\d)$/.exec(figure) ?? ["", figure, ""];
  const { opens, testId, now } = heading;
  const written = (
    <>
      {whole}
      <span className={`text-[0.5em] tracking-[-0.02em] ${under ? "" : "text-muted"}`}>{cents}</span>
    </>
  );
  return (
    <PlaceHeading {...heading}>
      <p className={`numeric text-[56px] font-semibold leading-none tracking-[-0.04em] lg:text-[72px] ${under ? "text-danger" : ""}`} data-testid={testId}>
        {opens === undefined ? (
          written
        ) : (
          <button type="button" data-testid={`${testId}-open`} aria-haspopup="dialog" onClick={(event) => now.sheet.show(opens, event.currentTarget)} className="text-left">
            {written}
          </button>
        )}
      </p>
      {children}
    </PlaceHeading>
  );
}

/** The same place while there is no figure to say: why, in words. */
export function PlaceWords({ words, ...heading }: Heading & { words: string }) {
  return (
    <PlaceHeading {...heading}>
      <p className="text-balance text-title font-semibold leading-[1.3]" data-testid={heading.testId}>
        {words}
      </p>
    </PlaceHeading>
  );
}

/** A row of a place that opens a sheet: words at the left, and at the right an arrow or what stands for it. */
export function PlaceRow({ sheet, path, testId, end, children }: { sheet: SheetState; path: string; testId: string; end?: ReactNode; children: ReactNode }) {
  return (
    <button type="button" data-testid={testId} aria-haspopup="dialog" onClick={(event) => sheet.show(path, event.currentTarget)} className="flex min-h-12 w-full items-center justify-between gap-3 border border-edge bg-surface px-4 text-left text-body font-medium hover:bg-desk">
      {children}
      {end ?? <Next className="text-muted" />}
    </button>
  );
}

/** A button of a place: it opens its sheet. One that cannot be done yet opens too: a screen reader is told why, and the sheet says what to do about it. */
export function PlaceButton({ sheet, path, testId, main = false, lacks = null, children }: { sheet: SheetState; path: string; testId: string; main?: boolean; lacks?: string | null; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <button
        type="button"
        data-testid={testId}
        aria-haspopup="dialog"
        aria-describedby={lacks === null ? undefined : `${testId}-why`}
        data-lacks={lacks === null ? undefined : true}
        onClick={(event) => sheet.show(path, event.currentTarget)}
        className={`${BUTTON_SHAPE} ${BUTTON[main ? "solid" : "outlined"]}`}
      >
        {children}
      </button>
      {lacks === null ? null : (
        <span id={`${testId}-why`} hidden>
          {lacks}
        </span>
      )}
    </div>
  );
}

/** The main button of a place for something that belongs to another: it goes there, and what it is for opens over that place, never over this one. */
export function PlaceWay({ place, opens, testId, lacks = null, children }: { place: string; opens: string; testId: string; lacks?: string | null; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <Link href={place} data-testid={testId} aria-describedby={lacks === null ? undefined : `${testId}-why`} data-lacks={lacks === null ? undefined : true} onClick={() => openThere(place, opens)} className={`${BUTTON_SHAPE} ${BUTTON.solid}`}>
        {children}
      </Link>
      {lacks === null ? null : (
        <span id={`${testId}-why`} hidden>
          {lacks}
        </span>
      )}
    </div>
  );
}
