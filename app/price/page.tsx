import type { Metadata } from "next";
import { ComingSoon } from "@/app/ui/coming-soon";

export const metadata: Metadata = { title: "Price" };

export default function Page() {
  return <ComingSoon title="Price" lead="The accrual price, each oracle, the median and the limit that results." />;
}
