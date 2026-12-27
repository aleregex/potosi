/** 22 February 2026 through two rules, side by side. The numbers are those of docs/evidence/february-2026.json. */
import { useState } from "react";
import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { formatMoney, replayFebruary } from "@/lib/potosi";
import { errorLabel } from "@/lib/potosi/break-it-live";

const DOCS = "https://github.com/aleregex/potosi/blob/main/docs/february.md";

/**
 * `refusals` is what the visitor's contracts answered to each loan. Without it,
 * the answers are those of the simulated rules.
 */
export function FebruaryPanel({ live = false, refusals }: { live?: boolean; refusals?: Array<string | null> }) {
  const { copy, locale } = useCopy();
  const text = copy.february;
  const [replay] = useState(replayFebruary);
  const money = (value: bigint) => formatMoney(value, locale);
  const price = (value: bigint) => formatMoney(value, locale, 4);
  const answers = refusals ?? replay.loans.map(({ refusal }) => (refusal === null ? null : errorLabel(refusal.errorName)));
  const refused = replay.loans.every((_, index) => (answers[index] ?? null) !== null);

  return (
    <section lang={locale} className="max-w-2xl space-y-2.5" data-testid="february">
      <h3 className="font-semibold">{text.title}</h3>
      <p>
        {fill(text.happened, { before: price(replay.priceBefore), pushed: price(replay.pushedPrice), official: price(replay.officialValue) })}
      </p>
      <p className="font-semibold" data-testid="february-replay">
        {live ? text.live : text.simulated}
      </p>
      <table className="w-full text-left">
        <thead>
          <tr className="align-bottom text-[13px] text-muted">
            <th className="py-1 font-medium">{text.loan}</th>
            <th className="py-1 pl-3 text-right font-medium">{text.believer}</th>
            <th className="py-1 pl-3 text-right font-medium">Potosí</th>
          </tr>
        </thead>
        <tbody>
          {replay.loans.map((loan, index) => (
            <tr key={index} className="border-t border-line/70" data-testid="february-loan">
              <td className="numeric py-1.5">{index + 1}</td>
              <td className="numeric py-1.5 pl-3 text-right">{money(loan.naive)}</td>
              <td className="py-1.5 pl-3 text-right">{(answers[index] ?? null) === null ? text.notRefused : text.refused}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-line font-semibold">
            <th className="py-1.5 font-semibold" scope="row">
              {text.lent}
            </th>
            <td className="numeric py-1.5 pl-3 text-right text-danger" data-testid="february-naive">
              {money(replay.naiveLent)}
            </td>
            <td className="numeric py-1.5 pl-3 text-right text-positive" data-testid="february-potosi">
              {refused ? money(0n) : "—"}
            </td>
          </tr>
        </tfoot>
      </table>
      <p>{fill(text.missing, { worth: money(replay.bondsWorth), missing: money(replay.naiveShortfall) })}</p>
      {refused ? <p data-testid="february-reason">{fill(text.reason, { error: answers[0] ?? "" })}</p> : null}
      <p className="text-muted">
        {text.model} {text.counting}{" "}
        <a className="underline" href={DOCS} target="_blank" rel="noreferrer">
          {text.sources}
        </a>
      </p>
    </section>
  );
}
