import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { PotosiProvider } from "./potosi-provider";
import { AppShell } from "./ui/app-shell";
import "./globals.css";

// One variable family. Its width axis sets titles and figures apart from the text.
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: { default: "Potosí", template: "%s · Potosí" },
  description: "PTSI: a digital dollar issued against tokenized Treasury bonds on Stellar. Spend at any hour while the bond keeps earning.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <PotosiProvider>
          <AppShell>{children}</AppShell>
        </PotosiProvider>
      </body>
    </html>
  );
}
