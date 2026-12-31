import type { ReactNode } from "react";
import { Inside } from "@/app/ui/inside";

/** The pages of an account. The three places among them have a layout of their own. */
export default function InsideLayout({ children }: { children: ReactNode }) {
  return <Inside>{children}</Inside>;
}
