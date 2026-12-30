/** What really happened on testnet, from the record of a `pnpm break-it` run. */
import { Badge, SECTION, SECTION_TITLE } from "@/app/ui/primitives";
import { ATTACKS } from "@/lib/potosi";
import type { BreakItRecord, RecordedAttack } from "@/lib/potosi/break-it-record";
import { Oracles, Step, TESTNET_INTENTS } from "./evidence";

const VERDICTS: Record<RecordedAttack["status"], { text: string; tone: "positive" | "danger" | "warning" }> = {
  rejected: { text: "Rejected as expected", tone: "positive" },
  failed: { text: "Not rejected as expected", tone: "danger" },
  skipped: { text: "Not run", tone: "warning" },
};

function Attack({ attack }: { attack: RecordedAttack }) {
  const { id } = attack;
  const verdict = VERDICTS[attack.status];
  return (
    <section className={`min-w-0 text-small ${SECTION}`} data-testid={`recorded-${id}`}>
      <h3 className={SECTION_TITLE}>{ATTACKS.find((known) => known.id === id)?.title}</h3>
      <p className="mt-1 text-muted">{TESTNET_INTENTS[id]}</p>
      <p className="mt-3">
        <Badge tone={verdict.tone} testId={`recorded-${id}-verdict`}>
          {verdict.text}
        </Badge>
        {attack.status === "rejected" ? null : <span className="ml-2 break-words">{attack.detail}</span>}
      </p>
      {attack.oracles ? <Oracles oracles={attack.oracles} rowId="recorded-oracle-row" priceId="recorded-price" /> : null}
      <h4 className="mt-3 font-semibold">Steps</h4>
      <ol>
        {attack.steps.map((step, index) => (
          <Step key={index} testId={`recorded-${id}`} step={step} />
        ))}
      </ol>
    </section>
  );
}

export function RecordedRun({ record }: { record: BreakItRecord }) {
  const [day, time] = new Date(record.recordedAt).toISOString().split("T");
  return (
    <section className="space-y-4" data-testid="recorded-run" aria-labelledby="recorded-title">
      <div>
        <h2 id="recorded-title" className="display text-head">
          Recorded run from {day}, not live
        </h2>
        <p className="mt-1 max-w-2xl text-small">
          These are transactions from a recorded run of <code className="code whitespace-nowrap">pnpm break-it</code> on
          Stellar testnet. They were sent from a command line to the contracts everybody shares, not by you just now.
        </p>
        <p className="mt-1 text-small text-muted" data-testid="recorded-date">
          Recorded on {day} at {time.slice(0, 5)} UTC.
        </p>
      </div>
      <div className="grid grid-cols-1 items-start gap-x-10 gap-y-6 lg:grid-cols-2">
        {record.attacks.map((attack) => (
          <Attack key={attack.id} attack={attack} />
        ))}
      </div>
    </section>
  );
}
