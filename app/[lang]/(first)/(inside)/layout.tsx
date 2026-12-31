import type { ReactNode } from "react";
import { Inside } from "@/app/ui/inside";

/** The pages of an account. Around them there is only the brand and the places: app/ui/frame.tsx. */
export default function InsideLayout({ children }: { children: ReactNode }) {
  return <Inside>{children}</Inside>;
}
