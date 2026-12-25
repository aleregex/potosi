import type { Metadata } from "next";
import { StoryScreen } from "@/app/demo/story-screen";

export const metadata: Metadata = { title: "Demo" };

export default function DemoPage() {
  return <StoryScreen />;
}
