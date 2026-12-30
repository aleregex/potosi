import type { ReactNode } from "react";
import { PlaceBar } from "@/app/ui/places";

export default function FirstLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <PlaceBar />
    </>
  );
}
