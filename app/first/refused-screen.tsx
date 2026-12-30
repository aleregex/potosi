"use client";

import { useSyncExternalStore } from "react";
import { useCopy } from "@/app/copy";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { ATTACKS, formatMoney, pathOperations, readRefusal, tabStore } from "@/lib/potosi";
import { Operations } from "./operations";
import { ButtonLink, Caps, Document, Ending, Entries, Figure, Hairline, OpenLine, Screen, Stamp, Title, Waiting } from "./parts";
import { useVisit, type Visit } from "./use-statement";

/** Screen 6: the contract said no, and what the visit showed. */
export function RefusedScreen() {
  const visit = useVisit();
  return visit === null ? <Waiting /> : <Refused visit={visit} />;
}

const never = () => () => {};

function Refused({ visit }: { visit: Visit }) {
  const { copy, locale } = useCopy();
  const t = copy.refused;
  const { client, account, statement } = visit;
  // Written before this screen opens and never while it is shown. As text, so that equal readings are equal.
  const skipped = useSyncExternalStore(never, () => new URLSearchParams(window.location.search).has("skip"));
  const refusal = skipped ? null : readRefusal(tabStore(), account.address);
  const operations = useFollowing(async (reader, address) => (address === null ? null : reader.activityOf(address))).data;
  const done = operations === null ? [] : pathOperations(operations.items);
  const last = refusal === null ? t.skippedLast : t.list[2];
  const money = (value: bigint) => <Figure>{formatMoney(value, locale)}</Figure>;

  return (
    <Screen
      intro={refusal === null ? <Title>{t.skippedTitle}</Title> : <Ending mark="failed"><Title>{t.title}</Title></Ending>}
      actions={
        <>
          <ButtonLink href="/break-it" look="primary" testId="more-attacks">
            {fill(t.more, { count: ATTACKS.length - 1 })}
          </ButtonLink>
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { href: "/how-it-works", text: t.how },
              { href: "/builders", text: t.builders },
            ].map(({ href, text }) => (
              <ButtonLink key={href} href={href} look="outlined">
                <span className="text-small lg:text-balance">{text}</span>
              </ButtonLink>
            ))}
          </div>
        </>
      }
    >
      {refusal === null ? null : (
        <Document gap="gap-2.5" testId="request">
          <div className="flex items-center justify-between gap-3">
            <Caps as="h2">{t.request}</Caps>
            <Stamp tone="danger">{t.stamp}</Stamp>
          </div>
          <Entries
            rows={[
              { label: t.asked, value: money(refusal.asked), testId: "refused-asked" },
              { label: t.limit, value: money(refusal.limit), testId: "refused-limit" },
              { label: t.received, value: money(refusal.received), testId: "refused-received" },
            ]}
          />
          <Hairline className="" />
          <p className="text-note text-muted">{t.contract}</p>
        </Document>
      )}
      {statement.kept > 0n && statement.owed === 0n ? (
        <ButtonLink href="/withdraw" look="outlined" testId="go-free">
          {copy.free.release}
        </ButtonLink>
      ) : null}
      <section className="flex flex-col gap-2">
        <Caps as="h2">{t.happened}</Caps>
        <ol className="flex flex-col gap-2 text-body leading-[1.4]">
          {[t.list[0], t.list[1], last].map((line, index) => (
            <li key={line} className="flex gap-2.5">
              <span aria-hidden="true" className="numeric text-muted">
                {index + 1}
              </span>
              {line}
            </li>
          ))}
        </ol>
        {done.length < 2 ? null : (
          <details data-testid="path-operations">
            <OpenLine>{fill(client.mode === "mock" ? t.seeSimulated : t.see, { count: done.length })}</OpenLine>
            <div className="pt-3">
              <Operations items={done} now={operations!.now} />
            </div>
          </details>
        )}
      </section>
    </Screen>
  );
}
