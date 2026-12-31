import type { ReactNode } from "react";
import { AtPlace } from "@/app/ui/places";

/** The three places of an account, the only pages with the bar: app/ui/places.tsx. */
export default function PlacesLayout({ children }: { children: ReactNode }) {
  return <AtPlace>{children}</AtPlace>;
}
