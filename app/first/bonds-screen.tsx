"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Glyph } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { bondsFromFaucet, formatYearlyRate } from "@/lib/potosi";
import { useEarning } from "./earning";
import { CENT, useFigures } from "./figures";
import { GrowthChart } from "./growth-chart";
import { missingOf } from "./missing";
import { PlaceButton, PlaceFigure, PlaceRow, PlaceScreen, type AtPlaceNow } from "./place-screen";
import { missingSale } from "./sell-sheet";
import { TestBondsButton, sellsHere, useBondSource } from "./test-bonds";

/** Earn: what the bonds are worth, how they grew, and buying or selling them. */
export function BondsScreen() {
  return (
    <PlaceScreen path="/bonds">
      {(now) => ({
        figure: <Worth now={now} />,
        document: <Growth now={now} />,
        fills: true,
        buttons: isEmpty(now) ? <FirstBonds now={now} /> : <Trade now={now} />,
        stacked: isEmpty(now),
        quiet: isEmpty(now) ? <Whence now={now} /> : undefined,
        last: now.visit.statement.bonds === 0n ? undefined : <How now={now} />,
        narrow: true,
      })}
    </PlaceScreen>
  );
}

const isEmpty = ({ visit: { statement } }: AtPlaceNow) => statement.bonds === 0n && statement.owed === 0n;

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
    <PlaceFigure now={now} title={t.title} about={isEmpty(now) ? undefined : about} testId="value" figure={money(statement.value)}>
      {statement.bonds > 0n ? (
        <>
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
        </>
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

const Growth = ({ now: { visit } }: { now: AtPlaceNow }) => <GrowthChart visit={visit} earning={useEarning(visit)} />;

/** The first bonds of an account with nothing: from the faucet where there is one, and from the desk. The only button in copper here. */
export function FirstBonds({ now: { visit, sheet, operations } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { client, mode } = usePotosi();
  const source = useBondSource(operations?.items ?? null);
  return (
    <>
      {source.left ? <TestBondsButton statement={visit.statement} look="solid" /> : null}
      {sellsHere(client, bondsFromFaucet(mode)) ? (
        <PlaceButton sheet={sheet} path="/buy" testId="buy-bonds" main={!source.left} lacks={missingOf(visit).deposit === "stopped" ? copy.account.lacks.later : null}>
          {copy.bonds.withUsdc}
        </PlaceButton>
      ) : null}
    </>
  );
}

/** Buying and selling, which weigh the same. */
function Trade({ now: { visit, sheet } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { lacks } = copy.account;
  const noSale = missingSale(visit);
  return (
    <>
      <PlaceButton sheet={sheet} path="/buy" testId="buy-bonds" lacks={missingOf(visit).deposit === "stopped" ? lacks.later : null}>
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

function How({ now: { sheet } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  return (
    <PlaceRow sheet={sheet} path="/yield" testId="growth-how">
      {copy.account.how}
    </PlaceRow>
  );
}

/** With no bonds, and no faucet to ask, where they come from. */
function Whence({ now }: { now: AtPlaceNow }) {
  const source = useBondSource(now.operations?.items ?? null);
  return source.left ? null : (
    <p className="text-center text-note leading-[1.35] text-muted lg:text-left" data-testid="where-bonds-come-from">
      {source.text}
    </p>
  );
}
