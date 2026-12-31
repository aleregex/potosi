"use client";

import Link from "next/link";
import { useCopy } from "@/app/copy";
import { Glyph } from "@/app/ui/icons";
import { useRoom } from "@/app/ui/places";
import { useFollowing } from "@/app/ui/use-reading";
import { AccountSheet, useAccountSheet } from "./account-sheet";
import { BUTTON, BUTTON_SHAPE } from "./action-button";
import { OperationDays, OperationsLoading } from "./operations";
import { Page, Title, Waiting } from "./parts";
import { useVisit } from "./use-statement";

const PATH = "/movements";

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
        <main className="flex w-full flex-1 flex-col gap-6 lg:max-w-[720px] lg:pt-8">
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
            <OperationDays items={data.items} now={data.now} open={({ hash }, from) => sheet.show(`/receipt/${hash}`, from)} />
          )}
        </main>
      </Page>
      <AccountSheet state={sheet} />
    </>
  );
}
