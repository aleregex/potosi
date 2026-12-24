import type { Metadata } from "next";
import { ComingSoon } from "@/app/ui/coming-soon";

export const metadata: Metadata = { title: "Sell" };

export default function Page() {
  return <ComingSoon title="Sell" lead="Sell the bond to the vault and receive PTSI instantly." />;
}
