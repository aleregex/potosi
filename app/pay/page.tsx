import type { Metadata } from "next";
import { ComingSoon } from "@/app/ui/coming-soon";

export const metadata: Metadata = { title: "Pay" };

export default function Page() {
  return <ComingSoon title="Pay" lead="Pay an invoice to an address in one step, straight from your collateral." />;
}
