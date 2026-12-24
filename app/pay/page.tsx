import type { Metadata } from "next";
import { PayScreen } from "./pay-screen";

export const metadata: Metadata = { title: "Pay" };

export default function PayPage() {
  return <PayScreen />;
}
