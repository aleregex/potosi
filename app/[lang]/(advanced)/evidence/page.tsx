import type { Metadata } from "next";
import { EvidenceScreen } from "@/app/evidence/evidence-screen";

export const metadata: Metadata = { title: "Evidence" };

export default function Page() {
  return <EvidenceScreen />;
}
