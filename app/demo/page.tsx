import type { Metadata } from "next";
import { StoryScreen } from "./story-screen";

export const metadata: Metadata = { title: "Demo" };

export default function DemoPage() {
  return <StoryScreen />;
}
