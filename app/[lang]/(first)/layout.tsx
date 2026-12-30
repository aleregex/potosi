import type { ReactNode } from "react";
import { PageProgress } from "@/app/first/progress";
import { PlaceBar } from "@/app/ui/places";

export default function FirstLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageProgress>{children}</PageProgress>
      <PlaceBar />
    </>
  );
}
