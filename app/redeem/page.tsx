import type { Metadata } from "next";
import { ComingSoon } from "@/app/ui/coming-soon";

export const metadata: Metadata = { title: "Redeem" };

export default function Page() {
  return <ComingSoon title="Redeem" lead="Swap PTSI for bond, 1 to 1." />;
}
