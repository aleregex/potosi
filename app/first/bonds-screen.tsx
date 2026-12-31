"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Glyph, Next } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { bondsFromFaucet, formatYearlyRate } from "@/lib/potosi";
import { useEarning } from "./earning";
import { CENT, useFigures } from "./figures";
import { GrowthChart } from "./growth-chart";
import { missingOf } from "./missing";
import { PlaceButton, PlaceFigure, PlaceScreen, type AtPlaceNow } from "./place-screen";
import { missingSale } from "./sell-sheet";
import { sellsHere, useBondSource } from "./test-bonds";

/** Earn: what the bonds are worth, how they grew, and buying or selling them. It is the same with bonds and without: the figures are zero, and the buttons are where they always are. */
export function BondsScreen() {
  const { client, mode } = usePotosi();
  // Bonds are bought with test USDC, inside the purchase. Only where nobody sells them is there something more to say.
  const sells = sellsHere(client, bondsFromFaucet(mode));
  return (
    <PlaceScreen path="/bonds">
      {(now) => ({
        figure: <Worth now={now} />,
        document: <Growth now={now} />,
        fills: true,
        buttons: <Trade now={now} />,
        quiet: now.visit.statement.bonds === 0n && !sells ? <Whence now={now} /> : undefined,
        narrow: true,
      })}
    </PlaceScreen>
  );
}

/** What the bonds are worth, how many they are and at what rate they earn, what they earned, and what is owed against them only when something is. */
function Worth({ now }: { now: AtPlaceNow }) {
  const { copy, locale } = useCopy();
  const { mode } = usePotosi();
  const { money, bonds } = useFigures();
  const { visit } = now;
  const { statement } = visit;
  const earning = useEarning(visit);
  const rate = formatYearlyRate(visit.price.accrual.ratePerDay, locale);
  const t = copy.account;
  const about = (
    <>
      <p>{copy.bonds.about}</p>
      {bondsFromFaucet(mode) ? <p data-testid="bonds-from">{t.faucet}</p> : null}
    </>
  );
  return (
    <PlaceFigure now={now} title={t.title} about={about} testId="value" figure={money(statement.value)}>
      <p className="text-body font-semibold leading-[1.35]" data-testid="row-bonds">
        <span data-testid="row-bonds-figure">{bonds(statement.bonds)}</span>
        {" · "}
        <span className="text-positive" data-testid="yearly-rate">
          {fill(t.rate, { rate })}
        </span>
      </p>
      {earning.since !== null && earning.since >= CENT ? (
        <p className="text-small leading-[1.4] text-positive" data-testid="earned-since">
          +{fill(t.since, { amount: money(earning.since) })}
        </p>
      ) : null}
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

/** The chart, with the way to how the bonds earn in its corner. */
function Growth({ now: { visit, sheet } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const how = (
    <button type="button" data-testid="growth-how" aria-haspopup="dialog" onClick={(event) => sheet.show("/yield", event.currentTarget)} className="-mr-1 -mt-1 flex min-h-9 shrink-0 items-center gap-1 self-start px-1 text-small font-medium text-muted hover:text-ink">
      {copy.account.how}
      <Next />
    </button>
  );
  return <GrowthChart visit={visit} earning={useEarning(visit)} how={how} />;
}

/** Buying, which is what most people come for and so in copper, and selling. */
function Trade({ now: { visit, sheet } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { lacks } = copy.account;
  const noSale = missingSale(visit);
  return (
    <>
      <PlaceButton sheet={sheet} path="/buy" testId="buy-bonds" main lacks={missingOf(visit).deposit === "stopped" ? lacks.later : null}>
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

/** With no bonds, where nobody sells any here: where they come from. */
function Whence({ now }: { now: AtPlaceNow }) {
  const source = useBondSource(now.operations?.items ?? null);
  return (
    <p className="text-center text-note leading-[1.35] text-muted lg:text-left" data-testid="where-bonds-come-from">
      {source.text}
    </p>
  );
}
