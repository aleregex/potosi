import type { Metadata } from "next";
import { BridgeScreen } from "./bridge-screen";

export const metadata: Metadata = { title: "Dollars from Ethereum" };

export default function Page() {
  return <BridgeScreen />;
}
