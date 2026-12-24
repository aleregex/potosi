import type { Metadata } from "next";
import { LendScreen } from "./lend-screen";

export const metadata: Metadata = { title: "Lending" };

export default function Page() {
  return <LendScreen />;
}
