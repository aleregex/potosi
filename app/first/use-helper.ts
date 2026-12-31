"use client";

import { useFollowing } from "@/app/ui/use-reading";

/** The helper of the account, followed through every change. `status` is undefined until it is read, and null without one. */
export function useHelper() {
  const { data, failed } = useFollowing(async (client, account) => (account === null ? null : { status: await client.agentOf(account) }));
  return { status: data?.status, failed };
}

/**
 * When the hosted helper last looked at this account, in unix seconds. Nothing
 * records it yet, so it is null and the screen says nothing: this is where a
 * record of the scheduled job is read once there is one.
 */
export function useLastHelperCheck(): number | null {
  return null;
}
