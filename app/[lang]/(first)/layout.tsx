import type { ReactNode } from "react";
import { PageProgress } from "@/app/first/progress";

export default function FirstLayout({ children }: { children: ReactNode }) {
  return <PageProgress>{children}</PageProgress>;
}
