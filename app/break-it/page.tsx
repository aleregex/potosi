import type { Metadata } from "next";
import { BreakItScreen } from "./break-it-screen";

export const metadata: Metadata = { title: "Break It" };

export default function Page() {
  return <BreakItScreen />;
}
