import type { Metadata } from "next";
import Link from "next/link";
import { StoryScreen } from "@/app/demo/story-screen";
import { TEXT_LINK } from "@/app/ui/primitives";
import { ServerNote } from "@/app/ui/server-note";

export const metadata: Metadata = { title: "Demo" };

export default function DemoPage() {
  return (
    <StoryScreen
      note={
        <ServerNote>
          <p>
            This is a guided tour that runs in your browser. It takes a test account through a loan: lock bonds, get dollars
            against them, pay with them, give them back and take the bonds out. Without scripts it shows nothing more than
            this.{" "}
            <Link className={TEXT_LINK} href="/proof">
              A loan made on testnet, as a page of text with a link to each transaction
            </Link>
            .
          </p>
        </ServerNote>
      }
    />
  );
}
