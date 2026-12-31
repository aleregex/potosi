"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Glyph } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { bondsFromFaucet, formatYearlyRate, type Activity } from "@/lib/potosi";
import { useEarning } from "./earning";
import { CENT, useFigures } from "./figures";
import { GrowthChart } from "./growth-chart";
import { Info } from "./info";
import { missingOf } from "./missing";
import { PlaceButton, PlaceFigure, PlaceScreen, type AtPlaceNow } from "./place-screen";
import { missingSale } from "./sell-sheet";
import { TestBondsButton, sellsHere, useBondSource } from "./test-bonds";

/** The first place, where everybody arrives: what the bonds are worth, how they grew, and buying or selling them. */
export function BondsScreen() {
  return (
    <PlaceScreen path="/bonds">
      {(now) => ({
        figure: <Worth now={now} />,
        document: <Growth now={now} />,
        fills: true,
        buttons: <Buttons now={now} />,
        stacked: isEmpty(now),
        quiet: <Count now={now} />,
      })}
    </PlaceScreen>
  );
}

const isEmpty = ({ visit: { statement } }: AtPlaceNow) => statement.bonds === 0n && statement.owed === 0n;

/** What the bonds are worth, what they earned and at what rate, and what is owed against them only when something is. */
function Worth({ now }: { now: AtPlaceNow }) {
  const { copy, locale } = useCopy();
  const { money } = useFigures();
  const { visit } = now;
  const { statement } = visit;
  const earning = useEarning(visit);
  const rate = formatYearlyRate(visit.price.accrual.ratePerDay, locale);
  const t = copy.account;
  return (
    <PlaceFigure now={now} title={t.title} testId="value" figure={money(statement.value)}>
      {statement.bonds > 0n ? (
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
      {statement.owed === 0n ? null : (
        <p className="text-small leading-[1.4] text-muted" data-testid="debt-line">
          <span data-testid="owed">{fill(copy.bonds.owing, { owed: money(statement.owed) })}</span>
          {statement.net === 0n ? null : (
            <>
              {" · "}
              <span data-testid="net">{fill(copy.bonds.net, { net: money(statement.net) })}</span>
            </>
          )}
        </p>
      )}
    </PlaceFigure>
  );
}

const Growth = ({ now: { visit, sheet } }: { now: AtPlaceNow }) => <GrowthChart visit={visit} earning={useEarning(visit)} explain={(from) => sheet.show("/yield", from)} />;

/** Buying and selling. With nothing yet, the first bonds: from the faucet where there is one, and from the desk. */
function Buttons({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { client, mode } = usePotosi();
  const { visit, sheet, operations } = now;
  const items: readonly Activity[] | null = operations?.items ?? null;
  const source = useBondSource(items);
  const missing = missingOf(visit);
  const { lacks } = copy.account;
  if (isEmpty(now)) {
    const sells = sellsHere(client, bondsFromFaucet(mode));
    return (
      <>
        {source.left ? <TestBondsButton statement={visit.statement} look="solid" /> : null}
        {sells ? (
          <PlaceButton sheet={sheet} path="/buy" testId="buy-bonds" main={!source.left} lacks={missing.deposit === "stopped" ? lacks.later : null}>
            {copy.bonds.withUsdc}
          </PlaceButton>
        ) : null}
      </>
    );
  }
  const noSale = missingSale(visit);
  return (
    <>
      <PlaceButton sheet={sheet} path="/buy" testId="buy-bonds" main lacks={missing.deposit === "stopped" ? lacks.later : null}>
        <Glyph name="buy" />
        {copy.bonds.buy}
      </PlaceButton>
      <PlaceButton sheet={sheet} path="/sell" testId="go-sell" lacks={noSale === null ? null : noSale === "bonds" ? lacks.bonds : lacks.later}>
        <Glyph name="sell" />
        {copy.bonds.sell}
      </PlaceButton>
    </>
  );
}

/** How many there are. With none, and no faucet to ask, where they come from. */
function Count({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const { bonds } = useFigures();
  const source = useBondSource(now.operations?.items ?? null);
  const { statement } = now.visit;
  if (isEmpty(now)) {
    return source.left ? null : (
      <p className="text-center text-note leading-[1.35] text-muted lg:text-left" data-testid="where-bonds-come-from">
        {source.text}
      </p>
    );
  }
  return (
    <div className="relative flex min-h-9 items-center justify-center gap-1 text-small text-muted lg:justify-start" data-testid="row-bonds">
      <p className="numeric" data-testid="row-bonds-figure">
        {bonds(statement.bonds)}
      </p>
      <Info about={copy.bonds.title} testId="bonds-info" side="above">
        <p>{copy.bonds.about}</p>
        {bondsFromFaucet(mode) ? <p data-testid="bonds-from">{copy.account.faucet}</p> : null}
      </Info>
    </div>
  );
}
