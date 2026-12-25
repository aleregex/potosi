import type { Metadata } from "next";
import { RedeemScreen } from "@/app/redeem/redeem-screen";

export const metadata: Metadata = { title: "Swap for bonds" };

export default function RedeemPage() {
  return <RedeemScreen />;
}
