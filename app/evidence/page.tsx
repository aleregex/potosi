import type { Metadata } from "next";
import { ComingSoon } from "@/app/ui/coming-soon";

export const metadata: Metadata = { title: "Evidence" };

export default function Page() {
  return <ComingSoon title="Evidence" lead="Contract IDs, transaction hashes and explorer links." />;
}
