"use client";

import Link from "next/link";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useRoom } from "@/app/ui/frame";
import { Glyph } from "@/app/ui/icons";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { bondsFromFaucet, formatShare, formatYearlyRate, situationOf, type AccountAction, type Activity, type Statement } from "@/lib/potosi";
import { AccountSheet, useAccountSheet } from "./account-sheet";
import { BANNER, BUTTON, BUTTON_SHAPE, OneProblem } from "./action-button";
import { useEarning } from "./earning";
import { CENT, useFigures } from "./figures";
import { GrowthChart } from "./growth-chart";
import { Info } from "./info";
import { LimitBar, useLimit } from "./limit-bar";
import { missingOf } from "./missing";
import { LastOperations, OperationsLoading } from "./operations";
import { Block, INLINE_LINK, Page, Waiting } from "./parts";
import { PendingLine } from "./pending";
import { PriceMessage, usePriceRefresh } from "./price-refresh";
import type { SheetState } from "./sheet";
import { StatusLine } from "./status-line";
import { TestBondsButton, sellsHere, useBondSource } from "./test-bonds";
import { useVisit, type Visit } from "./use-statement";

export const ACTION_TEST_ID: Record<AccountAction, string> = { deposit: "go-deposit", withdraw: "go-withdraw", get: "go-get", giveBack: "go-give-back" };

const CARD = "border border-edge bg-surface p-4 lg:p-5";

/**
 * On a phone the first view ends with the buttons, whole, right over the bar of
 * places, and the chart takes the height that is left. What comes next starts
 * under the bar, so that nothing is cut by it; in a tall window the
 * other actions, a row of 86px with its gap, are in the first view too. With no
 * bonds there are two buttons, one over the other, and that takes a taller
 * one. 95px are the header with the space around it, 16 the gap before the bar.
 */
const FIRST_VIEW = {
  some: "max-lg:min-h-[min(100svh-var(--bar)-var(--band)-95px-16px,820px)] max-lg:[@media(min-height:780px)]:min-h-[min(100svh-var(--bar)-var(--band)-95px-16px-86px,820px)]",
  empty: "max-lg:min-h-[min(100svh-var(--bar)-var(--band)-95px-16px,820px)] max-lg:[@media(min-height:920px)]:min-h-[min(100svh-var(--bar)-var(--band)-95px-16px-86px,820px)]",
};

/** The one screen of an account: what the bonds are worth, how they grew, and what can be done. Every operation opens over it. */
export function AccountScreen() {
  useRoom("account");
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const visit = useVisit();
  const operations = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  const sheet = useAccountSheet();
  const t = copy.account;
  if (visit === null) {
    return (
      <Waiting blocks={<AccountBlocks />}>
        <p className="text-small leading-[1.45] text-muted" data-testid="account-about">
          {t.about}{" "}
          <Link href="/proof" className={INLINE_LINK}>
            {copy.enter.proof}
          </Link>
          {". "}
          <Link href="/accounts" className={INLINE_LINK}>
            {copy.accounts.link}
          </Link>
          .
        </p>
      </Waiting>
    );
  }
  const items = operations.data?.items ?? null;
  return (
    <>
      <Page>
        {/* One order at every width: what there is, how it grew, which is the main thing to see, and what can be done; then the bonds, the dollars and the last operations, beside it where there is room. */}
        <main className="flex flex-1 flex-col gap-4 lg:grid lg:flex-none lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:items-start lg:gap-x-12 lg:gap-y-6 lg:pt-6">
          <div className="flex min-w-0 flex-col gap-4">
            <div data-testid="first-view" className={`flex flex-col gap-4 ${mode === "mainnet" ? "[--band:0px]" : "[--band:33px]"} ${FIRST_VIEW[visit.statement.bonds === 0n ? "empty" : "some"]}`}>
              <Notices visit={visit} />
              <Worth visit={visit} sheet={sheet} />
              <Growth visit={visit} sheet={sheet} />
              <MainActions visit={visit} sheet={sheet} operations={items} />
            </div>
            <Others visit={visit} sheet={sheet} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <Bonds visit={visit} />
            <Dollars visit={visit} />
            <section className={CARD} data-testid="operations">
              <h2 className="pb-1 text-body font-semibold">{t.operations}</h2>
              {operations.data === null ? (
                operations.failed ? (
                  <p className="text-body text-muted">{t.noOperations}</p>
                ) : (
                  <OperationsLoading />
                )
              ) : operations.data.items.length === 0 ? (
                <p className="text-small leading-[1.45] text-muted">{t.noneYet}</p>
              ) : (
                <LastOperations items={operations.data.items} now={operations.data.now} open={({ hash }, from) => sheet.show(`/receipt/${hash}`, from)} />
              )}
            </section>
          </div>
        </main>
      </Page>
      <AccountSheet state={sheet} />
    </>
  );
}

/** The shape of the account while it is read. */
const AccountBlocks = () => (
  <>
    <div className="flex flex-col gap-3 border border-edge bg-surface p-4">
      <Block className="h-5 w-1/3" />
      <Block className="h-60 w-full" />
    </div>
    <div className="grid grid-cols-2 gap-2.5">
      <Block className="h-[50px]" />
      <Block className="h-[50px]" />
    </div>
    <div className="border border-edge bg-surface p-4">
      <OperationsLoading />
    </div>
  </>
);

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

/** Over everything else, only what went wrong. While new prices are on their way nothing did: that is for a screen reader alone. */
function Notices({ visit }: { visit: Visit }) {
  const refresh = usePriceRefresh();
  const updating = refresh.state === "updating";
  return (
    <>
      {updating ? <PriceMessage {...refresh} at="room" /> : null}
      <div className="flex flex-col gap-3 empty:hidden">
        {updating ? null : <PriceMessage {...refresh} at="room" />}
        <NotNow visit={visit} updating={updating} />
      </div>
    </>
  );
}

/** What stands in the way from outside the account. */
function NotNow({ visit, updating }: { visit: Visit; updating: boolean }) {
  const { copy } = useCopy();
  const missing = missingOf(visit);
  const t = copy.account.notNow;
  const why = missing.deposit === "stopped" ? t.stopped : missing.get === "price" && !updating ? t.price : null;
  return why === null ? null : (
    <p className={BANNER} data-testid="not-now">
      {why}
    </p>
  );
}

function bondsText({ bonds, wallet, kept }: Statement): "none" | "kept" | "wallet" | "both" {
  if (bonds === 0n) return "none";
  return wallet === 0n ? "kept" : kept === 0n ? "wallet" : "both";
}

/** The big figure with its cents smaller. A screen reader hears it whole. */
function Big({ children }: { children: string }) {
  const [, whole, cents] = /^(.*)([.,]\d\d)$/.exec(children) ?? ["", children, ""];
  return (
    <p className="numeric text-[56px] font-semibold leading-none tracking-[-0.04em] lg:text-[72px]" data-testid="value">
      {whole}
      <span className="text-[0.5em] tracking-[-0.02em] text-muted">{cents}</span>
    </p>
  );
}

/** What the bonds are worth, what they earned and at what rate, and under it what is owed against them. */
function Worth({ visit, sheet }: { visit: Visit; sheet: SheetState }) {
  const { copy, locale } = useCopy();
  const { money } = useFigures();
  const rate = formatYearlyRate(visit.price.accrual.ratePerDay, locale);
  const earning = useEarning(visit);
  const { statement } = visit;
  const t = copy.account;
  const some = statement.bonds > 0n;
  return (
    <section data-testid="certificate" className="flex flex-col gap-2">
        <div className="flex h-9 items-center justify-between gap-3">
          <h1 className="shrink-0 text-body font-medium text-muted">{t.title}</h1>
          <OnItsWay visit={visit} sheet={sheet} />
        </div>
        <Big>{money(statement.value)}</Big>
        {some ? (
          <p className="text-body font-semibold leading-[1.35] text-positive">
            {earning.since !== null && earning.since >= CENT ? (
              <>
                <span data-testid="earned-since">+{fill(t.since, { amount: money(earning.since) })}</span>
                {" · "}
              </>
            ) : null}
            <span data-testid="yearly-rate">{fill(t.rate, { rate })}</span>
          </p>
        ) : (
          <p className="text-body leading-[1.4] text-muted" data-testid="no-bonds">
            {fill(t.none, { rate })}
          </p>
        )}
      {/* A debt is told beside what the bonds are worth, before anything else. */}
      {statement.owed === 0n ? null : (
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-body leading-[1.35]">
          {(["owed", "available"] as const).map((name) => (
            <div key={name} className="flex items-baseline gap-1.5">
              <dt className="text-muted">{t[name]}</dt>
              <dd className="numeric font-semibold" data-testid={name}>
                {money(statement[name])}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** How many bonds there are, and where. */
function Bonds({ visit: { statement } }: { visit: Visit }) {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const { bonds } = useFigures();
  const t = copy.account.bonds;
  if (statement.bonds === 0n) return null;
  return (
    <section data-testid="row-bonds" className="flex items-center justify-between gap-3 border border-edge bg-surface px-4 py-3 lg:px-5">
      <div className="min-w-0">
        <p className="numeric text-body font-semibold" data-testid="row-bonds-figure">
          {bonds(statement.bonds)}
        </p>
        <p className="text-note leading-[1.4] text-muted" data-testid="row-bonds-text">
          {fill(t[bondsText(statement)], { kept: bonds(statement.kept), wallet: bonds(statement.wallet) })}
        </p>
      </div>
      <Info about={t.title} testId="bonds-info">
        <p>{t.about}</p>
        {statement.wallet > 0n ? <p>{t.toDeposit}</p> : null}
        {bondsFromFaucet(mode) ? <p data-testid="bonds-from">{copy.account.faucet}</p> : null}
      </Info>
    </section>
  );
}

const Growth = ({ visit, sheet }: { visit: Visit; sheet: SheetState }) => <GrowthChart visit={visit} earning={useEarning(visit)} explain={(from) => sheet.show("/yield", from)} />;

type ActionName = "buy" | "get" | "giveBack" | "sell" | "more";

/** What can be done with an account. The test id is of the action itself, wherever it is shown. */
const ACTIONS: Record<ActionName, { testId: string; path: string }> = {
  buy: { testId: "buy-bonds", path: "/buy" },
  get: { testId: "go-get", path: "/get" },
  giveBack: { testId: "go-give-back", path: "/give-back" },
  sell: { testId: "go-sell", path: "/sell" },
  more: { testId: "go-more", path: "/more" },
};

/** The one or two things that come next in the state the account is in. They lead, and are not repeated below. */
function useLeading({ statement, ...visit }: Visit): ActionName[] {
  const { client, mode } = usePotosi();
  const missing = missingOf({ statement, ...visit });
  // A stopped account can receive no bonds.
  const buy = sellsHere(client, bondsFromFaucet(mode)) && missing.deposit !== "stopped";
  // With nothing left to take, giving back is what comes next.
  const second = statement.bonds === 0n && statement.owed === 0n ? null : missing.get === null ? "get" : statement.owed > 0n ? "giveBack" : null;
  return [...(buy ? (["buy"] as const) : []), ...(second === null ? [] : [second] as const)];
}

/** What comes next, in wide buttons. */
function MainActions({ visit, sheet, operations }: { visit: Visit; sheet: SheetState; operations: readonly Activity[] | null }) {
  const { copy } = useCopy();
  const source = useBondSource(operations);
  const { statement } = visit;
  const t = copy.account;
  const leading = useLeading(visit);
  const empty = statement.bonds === 0n && statement.owed === 0n;
  const words: Record<ActionName, string> = { ...t.short, buy: empty ? copy.bonds.buy : t.buyMore, get: t.actions.get, giveBack: t.actions.giveBack };
  return (
      <div data-testid="main-buttons" className="flex flex-col gap-2">
        <OneProblem>
          <div className={`grid gap-2.5 ${leading.length > 1 ? "grid-cols-2" : ""}`}>
            {leading.map((name, index) => (
              <button
                key={name}
                type="button"
                data-testid={name === "buy" ? "main-buy" : name === "get" ? "main-get" : "main-give-back"}
                aria-haspopup="dialog"
                onClick={(event) => sheet.show(ACTIONS[name].path, event.currentTarget)}
                className={`${BUTTON_SHAPE} ${BUTTON[index === 0 ? "solid" : "outlined"]}`}
              >
                <span data-testid={ACTIONS[name].testId} className="flex min-h-11 items-center justify-center gap-2 leading-tight">
                  <Glyph name={name} />
                  {words[name]}
                </span>
              </button>
            ))}
            {empty && source.faucet ? <TestBondsButton statement={statement} look={leading.length > 0 ? "outlined" : "solid"} disabled={!source.left} /> : null}
          </div>
        </OneProblem>
        {empty && (leading.length === 0 || !source.left) ? (
          <p className="text-center text-note leading-[1.35] text-muted" data-testid="where-bonds-come-from">
            {source.text}
          </p>
        ) : null}
      </div>
  );
}

/** The actions that do not lead, a drawing and a word each. All of them open. One that cannot be done yet is quieter: a screen reader is told why, and its sheet says what to do about it. */
function Others({ visit, sheet }: { visit: Visit; sheet: SheetState }) {
  const { copy } = useCopy();
  const leading = useLeading(visit);
  const names = (Object.keys(ACTIONS) as ActionName[]).filter((name) => !leading.includes(name));
  const { statement } = visit;
  const missing = missingOf(visit);
  const { lacks, short } = copy.account;
  const why = (name: ActionName): string | null => {
    if (name === "more" || name === "buy") return name === "buy" && missing.deposit === "stopped" ? lacks.later : null;
    if (name === "giveBack") return statement.owed === 0n ? lacks.debt : null;
    if (statement.bonds === 0n) return lacks.bonds;
    return missing.deposit === "stopped" || (name === "get" && missing.get !== null && missing.get !== "deposit") ? lacks.later : null;
  };
  return (
    <section data-testid="rows">
      <ul className="grid auto-cols-fr grid-flow-col divide-x divide-line border border-edge bg-surface">
        {names.map((name) => (
          <li key={name}>
            <button
              type="button"
              data-testid={ACTIONS[name].testId}
              aria-haspopup="dialog"
              aria-describedby={why(name) === null ? undefined : `${ACTIONS[name].testId}-why`}
              data-lacks={why(name) === null ? undefined : true}
              onClick={(event) => sheet.show(ACTIONS[name].path, event.currentTarget)}
              className={`flex h-[68px] w-full flex-col items-center justify-center gap-1.5 px-1 text-center text-note leading-tight outline-offset-[-4px] hover:bg-desk ${why(name) === null ? "font-medium" : "text-muted"}`}
            >
              <Glyph name={name} />
              {short[name]}
            </button>
            {why(name) === null ? null : (
              <span id={`${ACTIONS[name].testId}-why`} hidden>
                {why(name)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The sentence for the dollars. */
function dollarsText(statement: Statement): "noBonds" | "canTake" | "notNow" | "owing" | "owingFull" | "owingPaused" {
  const situation = situationOf(statement);
  return situation === "blocked" ? "notNow" : situation;
}

/** The optional part: dollars without selling. A figure, a bar and a word; what they mean is one press away. What is owed is at the top of the screen. */
function Dollars({ visit }: { visit: Visit }) {
  const { copy, locale } = useCopy();
  const { money } = useFigures();
  const { statement, account, price } = visit;
  const t = copy.account;
  const owing = statement.owed > 0n;
  const situation = dollarsText(statement);
  const text = fill(t.dollars[situation], { owed: money(statement.owed), available: money(statement.available) });
  const limit = useLimit(visit);
  const title = owing ? t.dollars.taken : t.dollars.offer;
  return (
    <section data-testid="row-dollars" className={`${CARD} flex flex-col gap-3`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-body font-semibold leading-[1.3]" data-testid={owing ? undefined : "row-dollars-offer"}>
          {title}
        </h2>
        <Info about={title} testId="dollars-info">
          {/* Without a price to lend at there is no share to name. */}
          {!owing && price.maxLtvBps > 0 ? <p data-testid="row-dollars-about">{fill(t.dollars.about, { share: formatShare(price.maxLtvBps, locale) })}</p> : null}
          {owing ? <p data-testid="loan-terms">{t.dollars.terms}</p> : null}
          {owing && limit.state === "calm" && !limit.reported ? <p data-testid="limit-text">{limit.text}</p> : null}
          <p className="text-muted">
            <abbr title={t.dollars.title} className="no-underline">
              {t.dollars.ticker}
            </abbr>{" "}
            {t.dollars.where}
          </p>
        </Info>
      </div>
      {owing ? <LimitBar visit={visit} brief /> : null}
      {/* While more can be taken, the two figures at the top say it all. */}
      {situation === "owing" ? null : (
        <p className="text-small leading-[1.4] text-ink" data-testid="row-dollars-text">
          {text}
        </p>
      )}
      <div className="flex items-baseline justify-between gap-4 border-t border-line pt-3">
        <p className="text-small text-muted">{t.dollars.held}</p>
        <p className="numeric shrink-0 whitespace-nowrap text-body font-semibold" data-testid="row-dollars-figure">
          {money(account.balances.ptsi)}
        </p>
      </div>
    </section>
  );
}
