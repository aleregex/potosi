import type { Metadata } from "next";
import { ComingSoon } from "@/app/ui/coming-soon";

export const metadata: Metadata = { title: "Break It" };

export default function Page() {
  return <ComingSoon title="Break It" lead="Five attacks, one click each. Watch them get rejected." />;
}
