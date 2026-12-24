"use client";

import { useRouter } from "next/navigation";
import { EnterDemoButton } from "./ui/account-gate";

/** Creates the test account and goes straight to the vault. */
export function HomeActions() {
  const router = useRouter();
  return <EnterDemoButton label="Enter the demo" onEntered={() => router.push("/vault")} />;
}
