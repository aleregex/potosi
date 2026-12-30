"use client";

import { useCopy } from "@/app/copy";
import { useFollowing } from "@/app/ui/use-reading";
import type { Locale } from "@/lib/i18n";
import type { Activity } from "@/lib/potosi";
import { AccountSheet, useAccountSheet } from "./account-sheet";
import { Operations, OperationsLoading } from "./operations";
import { Page, Title, Waiting } from "./parts";
import { useVisit } from "./use-statement";

/** The visitor's own day, which is also the one their clock shows beside each operation. */
const dayOf = (time: number) => new Date(time * 1000).toDateString();

function byDay(items: readonly Activity[]): Array<{ day: string; items: Activity[] }> {
  const days: Array<{ day: string; items: Activity[] }> = [];
  for (const item of items) {
    const day = dayOf(item.time);
    const last = days.at(-1);
    if (last?.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return days;
}

const clock = (locale: Locale) => (time: number) => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(time * 1000);

/** Every operation of the account, a list for each day. A press opens its receipt over it. */
export function OperationsScreen() {
  const { copy, locale } = useCopy();
  const visit = useVisit();
  const { data, failed } = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  const sheet = useAccountSheet();
  const t = copy.history;
  if (visit === null) return <Waiting />;
  const nameOf = (time: number, now: number) => {
    const day = dayOf(time);
    if (day === dayOf(now)) return t.today;
    if (day === dayOf(now - 86_400)) return t.yesterday;
    return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(time * 1000);
  };
  return (
    <>
      <Page>
        <main className="flex w-full flex-1 flex-col gap-6 lg:max-w-[720px] lg:pt-8">
          <Title>{t.title}</Title>
          {data === null ? (
            failed ? (
              <p className="text-body text-muted">{copy.account.noOperations}</p>
            ) : (
              <OperationsLoading />
            )
          ) : data.items.length === 0 ? (
            <p className="text-body leading-[1.45] text-muted">{copy.account.noneYet}</p>
          ) : (
            byDay(data.items).map(({ day, items }) => (
              <section key={day} data-testid="operations-day" className="flex flex-col gap-2">
                <h2 className="text-small font-semibold text-muted first-letter:uppercase">{nameOf(items[0].time, data.now)}</h2>
                <div className="border border-edge bg-surface px-4">
                  <Operations items={items} now={data.now} at={clock(locale)} open={({ hash }, from) => sheet.show(`/receipt/${hash}`, from)} />
                </div>
              </section>
            ))
          )}
        </main>
      </Page>
      <AccountSheet state={sheet} />
    </>
  );
}
