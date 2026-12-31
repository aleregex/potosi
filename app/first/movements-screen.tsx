"use client";

import Link from "next/link";
import { useState } from "react";
import { useCopy } from "@/app/copy";
import type { Activity } from "@/lib/potosi";
import { Glyph } from "@/app/ui/icons";
import { useRoom } from "@/app/ui/places";
import { useFollowing } from "@/app/ui/use-reading";
import { AccountSheet, useAccountSheet } from "./account-sheet";
import { BUTTON, BUTTON_SHAPE } from "./action-button";
import { OperationDays, OperationsLoading } from "./operations";
import { Page, Title, Waiting } from "./parts";
import { useVisit } from "./use-statement";

const PATH = "/movements";

/** The kinds the list can be narrowed to, in the order of their chips. Paying is sending. */
const CHIPS = ["buy", "sell", "mint", "repay", "deposit", "withdraw", "send", "receive"] as const;
type Chip = (typeof CHIPS)[number];
const chipOf = (kind: Activity["kind"]): Chip | null => (kind === "pay" ? "send" : (CHIPS as readonly string[]).includes(kind) ? (kind as Chip) : null);

const CHIP = "inline-flex min-h-9 shrink-0 items-center border border-edge px-3 text-small font-medium text-ink outline-offset-[-3px] hover:bg-desk aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-surface";

/**
 * The list, and over it a chip for each kind of movement that is in it.
 * Several can be on at once; "All" turns them off. It only narrows what was
 * read, by the kind each movement already has.
 */
function Filtered({ items, now, open }: { items: Activity[]; now: number; open: (item: Activity, from: HTMLElement) => void }) {
  const t = useCopy().copy.movements;
  const [on, setOn] = useState<readonly Chip[]>([]);
  const there = CHIPS.filter((chip) => items.some(({ kind }) => chipOf(kind) === chip));
  // A kind that left the list no longer narrows it.
  const chosen = on.filter((chip) => there.includes(chip));
  const shown = chosen.length === 0 ? items : items.filter(({ kind }) => chosen.some((chip) => chip === chipOf(kind)));
  return (
    <>
      {there.length < 2 ? null : (
        <div role="group" aria-label={t.filter} data-testid="movement-filter" className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0">
          <button type="button" data-testid="filter-all" aria-pressed={chosen.length === 0} onClick={() => setOn([])} className={CHIP}>
            {t.all}
          </button>
          {there.map((chip) => (
            <button key={chip} type="button" data-testid={`filter-${chip}`} aria-pressed={chosen.includes(chip)} onClick={() => setOn(chosen.includes(chip) ? chosen.filter((one) => one !== chip) : [...chosen, chip])} className={CHIP}>
              {t.kinds[chip]}
            </button>
          ))}
        </div>
      )}
      <OperationDays items={shown} now={now} open={open} />
    </>
  );
}

/** Every movement of the account, newest first, a list for each day. A press opens its receipt over it. */
export function MovementsScreen() {
  useRoom(PATH);
  const { copy } = useCopy();
  const visit = useVisit();
  const { data, failed } = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  const sheet = useAccountSheet(PATH);
  const t = copy.movements;
  if (visit === null) return <Waiting back="/account" />;
  return (
    <>
      <Page back="/account">
        <main className="flex w-full flex-1 flex-col gap-4 lg:max-w-[720px] lg:pt-4">
          <Title>{t.title}</Title>
          {data === null ? (
            failed ? (
              <p className="text-body text-muted">{copy.account.noOperations}</p>
            ) : (
              <OperationsLoading />
            )
          ) : data.items.length === 0 ? (
            <section data-testid="activity-empty" className="flex flex-col items-start gap-3 border border-edge bg-surface p-4 lg:p-5">
              <span className="grid size-11 place-items-center border border-line text-muted">
                <Glyph name="activity" />
              </span>
              <h2 className="text-lead font-semibold">{t.none}</h2>
              <p className="text-body leading-[1.45] text-muted">{copy.account.noneYet}</p>
              <Link href="/bonds" data-testid="activity-to-bonds" className={`mt-1 w-full ${BUTTON_SHAPE} ${BUTTON.outlined}`}>
                {t.toBonds}
              </Link>
            </section>
          ) : (
            <Filtered items={data.items} now={data.now} open={({ hash }, from) => sheet.show(`/receipt/${hash}`, from)} />
          )}
        </main>
      </Page>
      <AccountSheet state={sheet} />
    </>
  );
}
