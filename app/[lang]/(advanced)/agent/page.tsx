import type { Metadata } from "next";
import { HelperScreen } from "@/app/agent/helper-screen";

export const metadata: Metadata = { title: "Helper" };

export default function HelperPage() {
  return <HelperScreen />;
}
