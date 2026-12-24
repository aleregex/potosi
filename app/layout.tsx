import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { PotosiProvider } from "./potosi-provider";
import { DemoClock } from "./ui/demo-clock";
import { ModeStrip } from "./ui/mode-strip";
import { PasskeyBar } from "./ui/passkey-bar";
import { ReadProblem } from "./ui/read-problem";
import { SiteHeader } from "./ui/site-header";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Potosí", template: "%s · Potosí" },
  description: "PTSI: a digital dollar issued against tokenized Treasury bonds on Stellar. Spend at any hour while the bond keeps earning.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <ModeStrip />
        <PotosiProvider>
          <SiteHeader />
          <PasskeyBar />
          <DemoClock />
          <ReadProblem />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{children}</main>
        </PotosiProvider>
        <footer className="border-t border-line px-4 py-4 text-center text-xs text-muted">
          Potosí is a hackathon project. The demo runs on simulated data unless the strip at the top says otherwise.
        </footer>
      </body>
    </html>
  );
}
