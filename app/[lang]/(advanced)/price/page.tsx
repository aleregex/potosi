import type { Metadata } from "next";
import { cachedPrice } from "@/app/first/price";
import { PriceNote } from "@/app/price/price-note";
import { PriceScreen } from "@/app/price/price-screen";
import { resolveMode } from "@/lib/potosi/config";

export const metadata: Metadata = { title: "Price" };

/** Written in the language of its address, so no shell of it can be shared by the links to its two languages. It may block. */
export const instant = false;

export default async function PricePage() {
  return (
    <>
      <PriceScreen />
      <PriceNote price={await cachedPrice()} simulated={resolveMode() !== "testnet"} />
    </>
  );
}
