import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { PotosiProvider } from "./potosi-provider";
import { AppShell } from "./ui/app-shell";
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
        <PotosiProvider>
          <AppShell>{children}</AppShell>
        </PotosiProvider>
      </body>
    </html>
  );
}
