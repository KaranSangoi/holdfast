import "@fontsource-variable/atkinson-hyperlegible-next/index.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Shell } from "@/components/shell";

export const metadata: Metadata = {
  title: { default: "Holdfast", template: "%s | Holdfast" },
  description: "Keeps every update from Stripe, Shopify and GitHub safe, and gets it to each of your apps.",
  robots: { index: false }, // each visitor's space is private to them
};
export const viewport: Viewport = { themeColor: "#1d2f49" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
