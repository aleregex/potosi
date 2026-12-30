import type { ReactNode } from "react";
import { AdvancedFrame } from "@/app/ui/advanced-frame";
import { PlaceBar } from "@/app/ui/places";

export default function AdvancedLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AdvancedFrame>{children}</AdvancedFrame>
      <PlaceBar />
    </>
  );
}
