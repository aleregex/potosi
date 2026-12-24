/** What really happened on testnet, from the record of a `pnpm break-it` run. */
import { Badge, Card } from "@/app/ui/primitives";
import { ATTACKS, formatAmount, type AttackId } from "@/lib/potosi";
import type {
  BreakItRecord,
  RecordedAttack,
  RecordedOracles,
  RecordedReading,
  RecordedStep,
} from "@/lib/potosi/break-it-record";
import { transactionUrl } from "@/lib/potosi/soroban/deployment";

/** What the script tries on testnet, which is not always what the simulation tries. */
const INTENTS: Record<AttackId, string> = {
  "over-mint": "Get the smallest possible amount of PTSI above the limit of an account in the vault.",
  "lying-oracle": "Make one price source report 5% above the others, then get the dollars that price would allow.",
  "frozen-collateral": "Take value out of an account in the vault whose bond the issuer froze.",
  "thieving-agent": "Use the agent's key to take or create what the owner did not allow.",
  weekend:
    "Get more dollars than the age of the official price allows. The run used the age that price really had: it did not wait out a weekend.",
};

const VERDICTS: Record<RecordedAttack["status"], { text: string; tone: "positive" | "danger" | "warning" }> = {
  rejected: { text: "Rejected as expected", tone: "positive" },
  failed: { text: "Not rejected as expected", tone: "danger" },
  skipped: { text: "Not run", tone: "warning" },
};

const STEP_KINDS: Record<RecordedStep["kind"], string> = {
  tx: "Transaction",
  "failed-tx": "Failed on testnet",
  simulation: "Rejected in simulation, not sent",
};

const price7 = (units: string) => `$${formatAmount(BigInt(units), { minDecimals: 7 })}`;

function Step({ id, step }: { id: AttackId; step: RecordedStep }) {
  return (
    <li className="border-b border-line/70 py-2 last:border-b-0" data-testid={`recorded-${id}-step`}>
      <p className="break-words">{step.label}</p>
      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
        <span>{STEP_KINDS[step.kind]}</span>
        {step.kind === "tx" ? null : (
          <span className="numeric break-all font-semibold text-ink" data-testid={`recorded-${id}-error`}>
            {step.kind === "simulation" ? `${step.errorName} (${step.errorCode})` : step.errorName}
          </span>
        )}
        {step.kind === "simulation" ? null : (
          <a
            className="numeric underline"
            href={transactionUrl(step.hash)}
            title={step.hash}
            aria-label={`Transaction ${step.hash}`}
            target="_blank"
            rel="noreferrer"
          >
            {step.hash.slice(0, 8)}…{step.hash.slice(-8)}
          </a>
        )}
      </p>
    </li>
  );
}

function Readings({ title, readings }: { title: string; readings: RecordedReading[] }) {
  return (
    <table className="mt-3 w-full text-left">
      <caption className="text-left font-semibold">{title}</caption>
      <thead>
        <tr className="text-xs uppercase tracking-wide text-muted">
          <th className="py-1 font-medium">Price source</th>
          <th className="py-1 text-right font-medium">Reported</th>
          <th className="py-1 pl-3 font-medium">Used?</th>
        </tr>
      </thead>
      <tbody>
        {readings.map((reading) => (
          <tr key={reading.name} className="border-t border-line/70" data-testid="recorded-oracle-row">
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

function Oracles({ oracles }: { oracles: RecordedOracles }) {
  const moved = BigInt(oracles.mintPriceDuring) - BigInt(oracles.mintPriceBefore);
  return (
    <div className="mt-3 rounded-md border border-line p-3">
      <Readings title="Before the lie" readings={oracles.before} />
      <Readings title="During the lie" readings={oracles.during} />
      <p className="mt-3" data-testid="recorded-price">
        Price used for getting dollars: <span className="numeric font-semibold">{price7(oracles.mintPriceBefore)}</span>{" "}
        before, <span className="numeric font-semibold">{price7(oracles.mintPriceDuring)}</span> during the lie
        {moved === 0n
          ? " (unchanged)."
          : ` (it rose by $${formatAmount(moved, { minDecimals: 7 })}, the interest earned in those seconds).`}
      </p>
      <p className="mt-2 text-muted">
        At the honest price the account in the vault could take{" "}
        <span className="numeric">{formatAmount(BigInt(oracles.honestLimit))}</span> PTSI. The lying price would have
        allowed <span className="numeric">{formatAmount(BigInt(oracles.lieAllowed))}</span> PTSI.
      </p>
    </div>
  );
}

function Attack({ attack }: { attack: RecordedAttack }) {
  const { id } = attack;
  const verdict = VERDICTS[attack.status];
  return (
    <Card className="min-w-0 text-sm" data-testid={`recorded-${id}`}>
      <h3 className="text-[15px] font-semibold">{ATTACKS.find((known) => known.id === id)?.title}</h3>
      <p className="mt-1 text-muted">{INTENTS[id]}</p>
      <p className="mt-3">
        <Badge tone={verdict.tone} testId={`recorded-${id}-verdict`}>
          {verdict.text}
        </Badge>
        {attack.status === "rejected" ? null : <span className="ml-2 break-words">{attack.detail}</span>}
      </p>
      {attack.oracles ? <Oracles oracles={attack.oracles} /> : null}
      <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted">Steps</h4>
      <ol>
        {attack.steps.map((step, index) => (
          <Step key={index} id={id} step={step} />
        ))}
      </ol>
    </Card>
  );
}

export function RecordedRun({ record }: { record: BreakItRecord }) {
  return (
    <section className="space-y-4" data-testid="recorded-run" aria-labelledby="recorded-title">
      <div>
        <h2 id="recorded-title" className="text-base font-semibold">
          What happened on testnet
        </h2>
        <p className="mt-1 max-w-2xl text-sm">
          These are transactions from a recorded run of <code className="whitespace-nowrap">pnpm break-it</code> on
          Stellar testnet. Two of the attacks need the bond issuer&apos;s key, so they cannot be run from a browser.
        </p>
        <p className="mt-1 text-sm text-muted" data-testid="recorded-date">
          Recorded on {new Date(record.recordedAt).toISOString().slice(0, 16).replace("T", " at ")} UTC.
        </p>
      </div>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {record.attacks.map((attack) => (
          <Attack key={attack.id} attack={attack} />
        ))}
      </div>
    </section>
  );
}
