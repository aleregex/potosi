import type { Metadata } from "next";
import { cachedPrice } from "@/app/first/price";
import { PriceNote } from "@/app/price/price-note";
import { PriceScreen } from "@/app/price/price-screen";
import { resolveMode } from "@/lib/potosi/config";

export const metadata: Metadata = { title: "Price" };

export default async function PricePage() {
  return (
    <>
      <PriceScreen />
      <PriceNote price={await cachedPrice()} simulated={resolveMode() !== "testnet"} />
    </>
  );
}
