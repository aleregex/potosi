"use client";

import { useSyncExternalStore } from "react";
import { useCopy } from "@/app/copy";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { ATTACKS, formatMoney, readRefusal, tabStore, type Activity } from "@/lib/potosi";
import { Operations } from "./operations";
import { ButtonLink, Caps, Document, Entries, Figure, Hairline, INLINE_LINK, Screen, Stamp, Title, Waiting } from "./parts";
import { useVisit, type Visit } from "./use-statement";

/** The last time bonds were set aside, dollars taken and dollars given back, in the order they happened. */
export function threeOperations(items: readonly Activity[]): Activity[] {
  return ["deposit", "mint", "repay"].flatMap((kind) => items.find((item) => item.kind === kind) ?? []);
}

/** Screen 6: the contract said no, and what the visit showed. */
export function RefusedScreen() {
  const visit = useVisit();
  return visit === null ? <Waiting /> : <Refused visit={visit} />;
}

const never = () => () => {};

function Refused({ visit }: { visit: Visit }) {
  const { copy, locale } = useCopy();
  const t = copy.refused;
  const { client, account } = visit;
  // Written before this screen opens and never while it is shown. As text, so that equal readings are equal.
  const skipped = useSyncExternalStore(never, () => new URLSearchParams(window.location.search).has("skip"));
  const refusal = skipped ? null : readRefusal(tabStore(), account.address);
  const operations = useFollowing(async (reader, address) => (address === null ? null : reader.activityOf(address))).data;
  const three = operations === null ? [] : threeOperations(operations.items);
  const last = refusal === null ? t.skippedLast : t.list[2];
  const money = (value: bigint) => <Figure>{formatMoney(value, locale)}</Figure>;

  return (
    <Screen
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
                <span className="text-[14px]">{text}</span>
              </ButtonLink>
            ))}
          </div>
        </>
      }
    >
      <Title>{refusal === null ? t.skippedTitle : t.title}</Title>
      {refusal === null ? null : (
        <Document gap="gap-2.5" testId="request">
          <Caps as="h2">{t.request}</Caps>
          <Stamp tone="danger">{t.stamp}</Stamp>
          <Entries
            rows={[
              { label: t.asked, value: money(refusal.asked), testId: "refused-asked" },
              { label: t.limit, value: money(refusal.limit), testId: "refused-limit" },
              { label: t.received, value: money(refusal.received), testId: "refused-received" },
            ]}
          />
          <Hairline className="" />
          <p className="text-[13px] text-muted">{t.contract}</p>
        </Document>
      )}
      <section className="flex flex-col gap-2">
        <Caps as="h2">{t.happened}</Caps>
        <ol className="flex flex-col gap-2 text-[15px] leading-[1.4]">
          {[t.list[0], t.list[1], last].map((line, index) => (
            <li key={line} className="flex gap-2.5">
              <span aria-hidden="true" className="numeric text-muted">
                {index + 1}
              </span>
              {line}
            </li>
          ))}
        </ol>
        {three.length < 3 ? null : (
          <details data-testid="three-operations">
            <summary className={`w-fit list-none py-2 text-[14px] [&::-webkit-details-marker]:hidden ${INLINE_LINK}`}>
              {client.mode === "mock" ? t.seeSimulated : t.see}
            </summary>
            <div className="pt-1">
              <Operations items={three} now={operations!.now} />
            </div>
          </details>
        )}
      </section>
    </Screen>
  );
}
