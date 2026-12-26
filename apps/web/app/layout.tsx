import type { Metadata } from "next";
import type { ReactNode } from "react";
import Shell from "@/components/Shell";
import "./globals.css";


export const metadata: Metadata = {
  title: "prompt-bench",
  description: "Self-hosted LLM benchmark harness — runs locally, keys never leave this machine.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-[100dvh] flex-col font-sans">
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
