import type { Metadata } from "next";
import { PayScreen } from "@/app/pay/pay-screen";

export const metadata: Metadata = { title: "Pay" };

export default function PayPage() {
  return <PayScreen />;
}
