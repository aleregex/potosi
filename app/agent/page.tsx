import type { Metadata } from "next";
import { HelperScreen } from "./helper-screen";

export const metadata: Metadata = { title: "Helper" };

export default function HelperPage() {
  return <HelperScreen />;
}
