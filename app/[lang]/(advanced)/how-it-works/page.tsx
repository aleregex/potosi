import type { Metadata } from "next";
import { HowItWorksScreen } from "@/app/how-it-works/how-it-works-screen";

export const metadata: Metadata = { title: "How it works" };

export default function Page() {
  return <HowItWorksScreen />;
}
