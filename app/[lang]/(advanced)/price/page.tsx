import type { Metadata } from "next";
import { PriceScreen } from "@/app/price/price-screen";

export const metadata: Metadata = { title: "Price" };

export default function PricePage() {
  return <PriceScreen />;
}
