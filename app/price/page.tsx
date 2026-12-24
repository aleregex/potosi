import type { Metadata } from "next";
import { PriceScreen } from "./price-screen";

export const metadata: Metadata = { title: "Price" };

export default function PricePage() {
  return <PriceScreen />;
}
