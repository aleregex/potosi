"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { usePotosi, type AccountSnapshot } from "@/app/potosi-provider";
import { statementOf, type PotosiClient, type PriceInfo, type Statement } from "@/lib/potosi";

export interface Visit {
  client: PotosiClient;
  account: AccountSnapshot;
  price: PriceInfo;
  statement: Statement;
}

/**
 * The visitor's account, or null while it is read. Nobody in: the visit goes
 * back to the first screen, or to where one enters when a session ended by itself. `elsewhere` names the screen that fits the account
 * better than this one, if there is one.
 */
export function useVisit(elsewhere?: (visit: Visit) => string | null): Visit | null {
  const { client, account, snapshot, ended } = usePotosi();
  const router = useRouter();
  const visit =
    client !== null && snapshot !== null && snapshot.account !== null && snapshot.account.address === account
      ? { client, account: snapshot.account, price: snapshot.price, statement: statementOf(snapshot.account, snapshot.price) }
      : null;
  const target = client !== null && account === null ? (ended ? "/login" : "/") : visit === null ? null : (elsewhere?.(visit) ?? null);

  useEffect(() => {
    if (target !== null) router.replace(target);
  }, [router, target]);

  return target === null ? visit : null;
}
