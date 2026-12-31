/** A loan that passes the close line and is closed by somebody else. Always simulated: the deployed contracts cannot be hurried. */
import { useState } from "react";
import { useCopy } from "@/app/copy";
import { useCloseDelay } from "@/app/first/figures";
import { Button, SECTION, SECTION_TITLE } from "@/app/ui/primitives";
import { fill } from "@/lib/i18n";
import { LIVE_PARAMS, formatBps, formatCount, formatMoney, formatWhole } from "@/lib/potosi";
import { runClosing, type ClosingRun } from "@/lib/potosi/closing";

const RECORDED_RUN = "https://github.com/aleregex/potosi/blob/main/docs/security.md#shown-on-testnet";

function Result({ run }: { run: ClosingRun }) {
  const { copy, locale } = useCopy();
  const t = copy.closing;
  const delay = useCloseDelay();
  const money = (value: bigint) => formatMoney(value, locale);
  const price = (value: bigint) => formatMoney(value, locale, 4);
  const bonds = (value: bigint) => fill(t.amount, { count: formatCount(value, locale) });
  const steps = [
    ["loan", fill(t.loan, { bonds: formatWhole(run.bonds, locale), dollars: money(run.borrowed) })],
    ["fall", fill(t.fall, { before: price(run.priceBefore), after: price(run.priceAfter), reports: run.reports, line: money(run.line) })],
    ["reported", fill(t.reported, { error: run.early === null ? "" : `${run.early.errorName} (${run.early.code})` })],
    ["closed", fill(t.closed, { delay })],
  ] as const;
  const rows = [
    ["closer", t.closer, money(run.paid), bonds(run.seized)],
    ["borrower", t.borrower, bonds(run.seized), fill(t.cancelled, { dollars: money(run.paid) })],
  ] as const;
  return (
    <div className="mt-4 max-w-2xl space-y-3 border-l-[5px] border-muted pl-4 text-small" role="status" data-testid="closing-result">
      <p className="text-note text-muted">{t.simulated}</p>
      <ol className="list-decimal space-y-1.5 pl-5">
        {steps.map(([id, text]) => (
          <li key={id} data-testid={`closing-${id}`}>
            {text}
          </li>
        ))}
      </ol>
      <table className="w-full text-left">
        <thead>
          <tr className="text-note text-muted">
            <th className="py-1 font-medium">{t.who}</th>
            <th className="py-1 pl-3 text-right font-medium">{t.gave}</th>
            <th className="py-1 pl-3 text-right font-medium">{t.got}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([id, who, gave, got]) => (
            <tr key={id} className="border-t border-line align-baseline" data-testid={`closing-${id}`}>
              <th scope="row" className="py-1.5 font-medium">
                {who}
              </th>
              <td className="numeric py-1.5 pl-3 text-right">{gave}</td>
              <td className="numeric py-1.5 pl-3 text-right">{got}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p data-testid="closing-gain">{fill(t.gain, { worth: money(run.seizedWorth), gain: money(run.gained) })}</p>
      <p data-testid="closing-kept">{fill(t.kept, { bonds: formatCount(run.borrower.after.collateral, locale), dollars: money(run.borrower.after.ptsi) })}</p>
    </div>
  );
}

/** `live` says why the visitor's own contracts cannot show it, with the run that an earlier version of them made. */
export function ClosingCase({ live }: { live: boolean }) {
  const { copy, locale } = useCopy();
  const t = copy.closing;
  const delay = useCloseDelay();
  const [run, setRun] = useState<ClosingRun | null>(null);
  return (
    <section lang={locale} className={SECTION} data-testid="closing">
      <div className="gap-6 sm:flex sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className={SECTION_TITLE}>{t.title}</h2>
          <p className="mt-0.5 max-w-prose text-body text-muted">{fill(t.intent, { line: formatBps(LIVE_PARAMS.closeLtvBps), delay })}</p>
        </div>
        <Button variant={run ? "secondary" : "primary"} className="mt-3 shrink-0 sm:mt-0 sm:w-40" data-testid="closing-run" onClick={() => setRun(runClosing())}>
          {run ? t.again : t.run}
        </Button>
      </div>
      {live ? (
        <p className="mt-2 max-w-prose text-small text-muted" data-testid="closing-live">
          {fill(t.live, { delay })}{" "}
          <a className="underline" href={RECORDED_RUN} target="_blank" rel="noreferrer">
            {t.record}
          </a>
        </p>
      ) : null}
      {run ? <Result run={run} /> : null}
    </section>
  );
}
