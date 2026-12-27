import Link from "next/link";
import { ServerNote } from "@/app/ui/server-note";
import { TEXT_LINK } from "@/app/ui/primitives";
import { formatAmount, type PriceInfo } from "@/lib/potosi";
import { formatMoment, formatShare, formatYearlyRate } from "@/lib/potosi/present";
import { TESTNET_DEPLOYMENT, contractUrl } from "@/lib/potosi/soroban/deployment";

const dollars = (value: bigint) => `$${formatAmount(value, { minDecimals: 7 })}`;

/** The same figures as the screen above it, as the server read them. */
export function PriceNote({ price, simulated }: { price: PriceInfo | null; simulated: boolean }) {
  return (
    <ServerNote>
      <p>
        This page shows what one bond is worth and what can be taken against it: the official value reported by the
        issuer, how much it has earned since, what three separate price sources say, and the limit on new dollars, which
        falls as the official value gets older. The figures above are read by your browser.
      </p>
      {price === null ? (
        <p data-testid="price-note-unread">The network did not answer when the server made this page, so there are no figures in it.</p>
      ) : (
        <p data-testid="price-note-figures">
          The server read these from {simulated ? "the simulation, as it starts" : "Stellar testnet"}, at{" "}
          {formatMoment(price.now, "en")}. Official value: {dollars(price.nav)}, reported at {formatMoment(price.navTimestamp, "en")},
          earning {formatYearlyRate(price.accrual.ratePerDay, "en")} a year. Middle of the price sources:{" "}
          {price.oracleMedian === null ? "none, too few answer" : dollars(price.oracleMedian)}. Price for getting dollars:{" "}
          {price.mintPrice === null ? "none, so no new dollars can be taken" : dollars(price.mintPrice)}. Limit:{" "}
          {formatShare(price.maxLtvBps, "en")} of the value.
        </p>
      )}
      <p>
        {simulated ? null : (
          <>
            <a className={TEXT_LINK} href={contractUrl(TESTNET_DEPLOYMENT.price)} target="_blank" rel="noreferrer">
              The price contract
            </a>
            .{" "}
          </>
        )}
        <Link className={TEXT_LINK} href="/proof">
          A complete loan, with a link to each transaction
        </Link>
        .
      </p>
    </ServerNote>
  );
}
