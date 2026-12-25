import type { Metadata } from "next";
import { SellScreen } from "@/app/sell/sell-screen";

export const metadata: Metadata = { title: "Sell" };

export default function SellPage() {
  return <SellScreen />;
}
