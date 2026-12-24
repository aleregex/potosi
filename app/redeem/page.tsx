import type { Metadata } from "next";
import { RedeemScreen } from "./redeem-screen";

export const metadata: Metadata = { title: "Redeem" };

export default function RedeemPage() {
  return <RedeemScreen />;
}
