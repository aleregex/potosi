"use client";

import { useMemo } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { Badge, Card, PageHeader, Stat } from "@/app/ui/primitives";
import { Loading } from "@/app/ui/read-problem";
import { DEFAULT_PARAMS, ERROR_MESSAGES, formatAge, formatAmount, formatBps, simulateWeek, type OracleStatus, type PriceInfo } from "@/lib/potosi";
import { LimitChart, PriceChart } from "./week-charts";

const STATUS = {
  ok: { label: "ok", tone: "positive" },
  stale: { label: "stale", tone: "warning" },
  out_of_range: { label: "out of range", tone: "danger" },
  failed: { label: "failed", tone: "danger" },
} as const satisfies Record<OracleStatus, { label: string; tone: string }>;

const price7 = (value: bigint) => formatAmount(value, { minDecimals: 7 });

function MintPrice({ price }: { price: PriceInfo }) {
  if (price.mintPrice !== null) {
    return <Stat label="Price for getting dollars" value={price7(price.mintPrice)} unit="USD" hint="The lower of the official price with interest and the market price" testId="price-mint" />;
  }
  return (
    <div className="rounded-lg border border-danger/40 bg-danger/10 p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">Price for getting dollars</p>
      <p className="mt-1 text-sm font-semibold" data-testid="price-mint">
        {price.mintPriceError ? ERROR_MESSAGES[price.mintPriceError] : "Unavailable"}
      </p>
    </div>
  );
}

function Oracles({ price }: { price: PriceInfo }) {
  return (
    <Card>
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Price sources</h2>
      <table className="mt-2 w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th scope="col" className="py-1.5 font-medium">Price source</th>
            <th scope="col" className="py-1.5 text-right font-medium">Value (USD)</th>
            <th scope="col" className="py-1.5 text-right font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {price.oracles.map((oracle) => (
            <tr key={oracle.name} className="border-b border-line/70 last:border-b-0" data-testid={`oracle-row-${oracle.name}`}>
              <th scope="row" className="py-1.5 text-left font-medium">{oracle.name}</th>
              <td className="numeric py-1.5 text-right">{oracle.price === null ? "no value" : price7(oracle.price)}</td>
              <td className="py-1.5 text-right">
                <Badge tone={STATUS[oracle.status].tone}>{STATUS[oracle.status].label}</Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">Only readings marked ok count toward the market price.</p>
    </Card>
  );
}

export function PriceScreen() {
  const { mode, snapshot } = usePotosi();
  const week = useMemo(() => simulateWeek(), []);

  if (snapshot === null) return <Loading>Loading the price…</Loading>;
  const { price } = snapshot;
  // The charts are a simulated week. Real time has no place on them.
  const chartNow = mode === "mock" ? price.now : null;

  return (
    <div className="space-y-5">
      <PageHeader title="Price" lead="The bond's price and how much you can borrow against it today." />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Official price, with interest added" value={price7(price.navAccrued)} unit="USD" hint="The issuer's last price plus the interest earned since." testId="price-accrued" />
        <Stat
          label="Market price (middle of 3 sources)"
          value={price.oracleMedian === null ? "unavailable" : price7(price.oracleMedian)}
          unit={price.oracleMedian === null ? undefined : "USD"}
          hint="Cross-check from three price sources"
          testId="price-median"
        />
        <MintPrice price={price} />
        <Stat label="Official price age" value={formatAge(price.stalenessSecs)} hint={`Official price ${price7(price.nav)} USD, without interest`} testId="price-age" />
        <Stat
          label="Borrowing limit"
          value={price.maxLtvBps === 0 ? "paused" : formatBps(price.maxLtvBps)}
          hint="How many dollars you can get for each 100 of bonds."
          testId="price-limit"
        />
      </div>

      <Oracles price={price} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Price over a week</h2>
          <PriceChart points={week} now={chartNow} />
        </Card>
        <Card>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Borrowing limit over the same week</h2>
          <LimitChart points={week} now={chartNow} />
        </Card>
      </div>
      <p className="text-xs text-muted">
        {mode === "mock" ? null : "The numbers above are live from testnet; the charts are not. "}
        Both charts show a simulated week with the issuer publishing as usual and all price sources healthy. In this simulation the
        market price repeats the official price without interest, so those two lines overlap.
      </p>

      <Card>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">When an account in the vault can be closed</h2>
        <p className="mt-2 max-w-3xl text-sm">
          The locked bonds are Treasury bonds, whose official price rises a little at a time. What can go wrong is that the
          information gets old, so Potosí reacts by lowering how many new PTSI dollars you can get. If what you owe ends up above
          that lower limit, you cannot get more dollars or take bonds out until you pay back or the limit rises, and that alone
          never closes an account. An account can be closed only if what it owes stays above{" "}
          {formatBps(DEFAULT_PARAMS.closeLtvBps)} of its locked bonds&apos; value for more than 24 hours after someone reports it.
          A fall of the bond&apos;s price can cause that; a weekend or a missing price report cannot. Then anyone can pay back
          what it owes and take locked bonds worth that amount plus 2%.
        </p>
      </Card>
    </div>
  );
}
