/** The last recorded run of the attacks, in the HTML that the server sends: a visitor without scripts has nothing else here. */
import { SECTION, SECTION_TITLE } from "@/app/ui/primitives";
import { ATTACKS, type AttackId } from "@/lib/potosi";
import type { BreakItRecord } from "@/lib/potosi/break-it-record";
import { transactionJsonUrl } from "@/lib/potosi/soroban/deployment";
import { repository } from "@/package.json";
import { TransactionLink } from "./evidence";

const LINK = "underline underline-offset-2 hover:text-positive";
const VERDICTS = { rejected: "rejected, as expected", failed: "not rejected as expected", skipped: "not run" } as const;

const title = (id: AttackId) => ATTACKS.find((attack) => attack.id === id)?.title;

export function RecordedSummary({ record }: { record: BreakItRecord }) {
  const [day, time] = new Date(record.recordedAt).toISOString().split("T");
  return (
    <section className={`text-small ${SECTION}`} data-testid="recorded-summary" aria-labelledby="recorded-summary-title">
      <h2 id="recorded-summary-title" className={SECTION_TITLE}>
        What happened the last time we recorded it
      </h2>
      <p className="mt-1 max-w-2xl text-muted">
        Recorded on {day} at {time.slice(0, 5)} UTC, on Stellar testnet, by our own command line. It is not live. A call
        refused in simulation was not sent, so it has no transaction.
      </p>
      <p className="mt-1 max-w-2xl">
        <a className={LINK} href={`${repository}/actions/workflows/attack-run.yml`} target="_blank" rel="noreferrer">
          Scheduled runs of the attacks that need no admin signature
        </a>
      </p>
      <ul className="mt-2">
        {record.attacks.map(({ id, status, steps }) => (
          <li key={id} className="border-t border-line py-2" data-testid={`summary-${id}`}>
            <details>
              <summary className="min-h-8 cursor-pointer">
                <span className="font-semibold">{title(id)}</span>: {VERDICTS[status]}
              </summary>
              <ol className="mt-1 space-y-1 pl-4">
                {steps.map((step, index) => (
                  <li key={index} className="break-words">
                    {step.label}:{" "}
                    {step.kind === "simulation" ? (
                      <>
                        refused in simulation, {step.errorName} ({step.errorCode})
                      </>
                    ) : (
                      <>
                        {step.kind === "failed-tx" ? `failed on testnet, ${step.errorName}` : "went through"}, <TransactionLink hash={step.hash} />{" "}
                        <a className={`text-note ${LINK}`} href={transactionJsonUrl(step.hash)} target="_blank" rel="noreferrer">
                          as data (JSON)
                        </a>
                      </>
                    )}
                  </li>
                ))}
              </ol>
            </details>
          </li>
        ))}
        <li className="border-t border-line py-2" data-testid="summary-february">
          <span className="font-semibold">{title("february")}</span>: not in this run. It replays prices recorded from a real
          event.{" "}
          <a className={LINK} href={`${repository}/blob/main/docs/february.md`} target="_blank" rel="noreferrer">
            What happened and where each figure comes from
          </a>
          ,{" "}
          <a className={LINK} href={`${repository}/blob/main/docs/evidence/february-2026.json`} target="_blank" rel="noreferrer">
            the recorded figures
          </a>
          .
        </li>
      </ul>
    </section>
  );
}
