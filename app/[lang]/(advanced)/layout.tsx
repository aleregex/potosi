import type { ReactNode } from "react";
import { AdvancedFrame } from "@/app/ui/advanced-frame";

export default function AdvancedLayout({ children }: { children: ReactNode }) {
  return <AdvancedFrame>{children}</AdvancedFrame>;
}
