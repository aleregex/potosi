import Link from "next/link";
import { buttonClass } from "@/app/ui/primitives";

/** The two ways in: the guided story, or straight to the attacks. */
export function HomeActions() {
  return (
    <div className="flex flex-wrap gap-3">
      <Link href="/demo" className={buttonClass()} data-testid="start-story">
        Enter the demo
      </Link>
      <Link href="/break-it" className={buttonClass("secondary")} data-testid="home-break-it">
        Try to break it
      </Link>
    </div>
  );
}
