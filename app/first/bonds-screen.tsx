"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Glyph, Next } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { bondsFromFaucet, capabilitiesOf, formatYearlyRate } from "@/lib/potosi";
import { BUTTON, BUTTON_SHAPE } from "./button-look";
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
        quiet: now.visit.statement.bonds === 0n ? (sells ? undefined : <Whence now={now} />) : capabilitiesOf(mode).bondExchange ? <Adjust now={now} /> : undefined,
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
        {/* The rate is the way to how the bonds earn. */}
        <button type="button" data-testid="growth-how" aria-label={`${fill(t.rate, { rate })}. ${t.how}`} aria-haspopup="dialog" onClick={(event) => now.sheet.show("/yield", event.currentTarget)} className="-my-2 inline-flex min-h-9 items-center gap-1 text-positive underline decoration-dotted underline-offset-4 hover:decoration-solid">
          <span data-testid="yearly-rate">{fill(t.rate, { rate })}</span>
          <Next />
        </button>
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

function Growth({ now: { visit } }: { now: AtPlaceNow }) {
  return <GrowthChart visit={visit} earning={useEarning(visit)} />;
}

/** Buying, which is what most people come for and so in copper, and selling. */
function Trade({ now: { visit, sheet } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const { lacks } = copy.account;
  // On the exchange it is sold at its price, and not at the one that the vault would need.
  const noSale = capabilitiesOf(mode).bondExchange ? (visit.statement.bonds === 0n ? "bonds" : null) : missingSale(visit);
  return (
    <>
      <PlaceButton sheet={sheet} path="/buy" testId="buy-bonds" main lacks={missingOf(visit).deposit === "stopped" ? lacks.later : null}>
        <Glyph name="buy" />
        {copy.bonds.buyShort}
      </PlaceButton>
      <PlaceButton sheet={sheet} path="/sell" testId="go-sell" lacks={noSale === null ? null : noSale === "bonds" ? lacks.bonds : lacks.later}>
        <Glyph name="sell" />
        {copy.bonds.sellShort}
      </PlaceButton>
    </>
  );
}

/** Locking is a step of borrowing, but whoever owes nothing must also find the way to take the bonds out. */
function Adjust({ now: { sheet } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  return (
    <button type="button" data-testid="go-adjust" aria-haspopup="dialog" onClick={(event) => sheet.show("/adjust", event.currentTarget)} className={`${BUTTON_SHAPE} ${BUTTON.quiet}`}>
      {copy.network.bond.move}
    </button>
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
