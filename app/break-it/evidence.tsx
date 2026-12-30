/** How a step on testnet and the three price sources are shown, for a live run and for the recorded one. */
import { Badge } from "@/app/ui/primitives";
import { formatAmount, type AttackId } from "@/lib/potosi";
import type { RecordedOracles, RecordedReading, RecordedStep } from "@/lib/potosi/break-it-record";
import { transactionUrl } from "@/lib/potosi/soroban/deployment";

/** What is tried on testnet, which is not always what the simulation tries. */
export const TESTNET_INTENTS: Record<AttackId, string> = {
  "over-mint": "Get the smallest possible amount of PTSI above the limit of an account in the vault.",
  "lying-oracle": "Make one price source report 5% above the others, then get the dollars that price would allow.",
  "frozen-collateral": "Take value out of an account in the vault whose bond the issuer froze.",
  "thieving-agent": "Use the agent's key to take or create what the owner did not allow.",
  weekend:
    "Get more dollars than the age of the official price allows. The run used the age that price really had: it did not wait out a weekend.",
  february:
    "Take the three loans that were taken on 22 February 2026, with the recorded price in all three sources. The official price and the clock are today's.",
};

const STEP_KINDS: Record<RecordedStep["kind"], string> = {
  tx: "Transaction",
  "failed-tx": "Failed on testnet",
  simulation: "Rejected in simulation, not sent",
};

const price7 = (units: string) => `$${formatAmount(BigInt(units), { minDecimals: 7 })}`;

export function TransactionLink({ hash }: { hash: string }) {
  return (
    <a
      className="code underline"
      href={transactionUrl(hash)}
      title={hash}
      aria-label={`Transaction ${hash}`}
      target="_blank"
      rel="noreferrer"
    >
      {hash.slice(0, 8)}…{hash.slice(-8)}
    </a>
  );
}

export function Step({ testId, step, expected }: { testId: string; step: RecordedStep; expected?: string }) {
  return (
    <li className="border-b border-line/70 py-2 last:border-b-0" data-testid={`${testId}-step`}>
      <p className="break-words">{step.label}</p>
      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[13px] text-muted">
        <span>{STEP_KINDS[step.kind]}</span>
        {step.kind === "tx" ? null : (
          <span className="break-all font-semibold text-ink" data-testid={`${testId}-error`}>
            {step.kind === "simulation" ? `${step.errorName} (${step.errorCode})` : step.errorName}
          </span>
        )}
        {step.kind === "simulation" ? null : <TransactionLink hash={step.hash} />}
        {expected === undefined ? null : <span data-testid={`${testId}-expected`}>Expected: {expected}</span>}
      </p>
    </li>
  );
}

function Readings({ title, readings, testId }: { title: string; readings: RecordedReading[]; testId: string }) {
  return (
    <table className="mt-3 w-full text-left">
      <caption className="text-left font-semibold">{title}</caption>
      <thead>
        <tr className="text-[13px] text-muted">
          <th className="py-1 font-medium">Price source</th>
          <th className="py-1 text-right font-medium">Reported</th>
          <th className="py-1 pl-3 font-medium">Used?</th>
        </tr>
      </thead>
      <tbody>
        {readings.map((reading) => (
          <tr key={reading.name} className="border-t border-line/70" data-testid={testId}>
            <td className="py-1.5 font-medium">{reading.name}</td>
            <td className={`numeric py-1.5 text-right ${reading.counted ? "" : "text-danger line-through"}`}>
              {price7(reading.price)}
            </td>
            <td className="py-1.5 pl-3">
              <Badge tone={reading.counted ? "positive" : "danger"}>{reading.counted ? "Counted" : "Dropped"}</Badge>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Oracles({ oracles, rowId, priceId }: { oracles: RecordedOracles; rowId: string; priceId: string }) {
  const moved = oracles.mintPriceDuring === null ? null : BigInt(oracles.mintPriceDuring) - BigInt(oracles.mintPriceBefore);
  return (
    <div className="mt-3">
      <Readings title="Before the lie" readings={oracles.before} testId={rowId} />
      <Readings title="During the lie" readings={oracles.during} testId={rowId} />
      <p className="mt-3" data-testid={priceId}>
        Price used for getting dollars: <span className="numeric font-semibold">{price7(oracles.mintPriceBefore)}</span>{" "}
        before
        {oracles.mintPriceDuring === null || moved === null ? (
          ". During the lie the contract gave no price, so nobody could get dollars."
        ) : (
          <>
            , <span className="numeric font-semibold">{price7(oracles.mintPriceDuring)}</span> during the lie
            {moved === 0n ? " (unchanged)." : ` (it rose by $${formatAmount(moved, { minDecimals: 7 })}, the interest earned in those seconds).`}
          </>
        )}
      </p>
      <p className="mt-2 text-muted">
        At the honest price the account in the vault could take{" "}
        <span className="numeric">{formatAmount(BigInt(oracles.honestLimit))}</span> PTSI. The lying price would have
        allowed <span className="numeric">{formatAmount(BigInt(oracles.lieAllowed))}</span> PTSI.
      </p>
    </div>
  );
}
