import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Space_Grotesk } from "next/font/google";
import Link from "next/link";
import Logo from "@/components/Logo";
import type { ReactNode } from "react";
import "./globals.css";

const plexSans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-sans", display: "swap" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-mono", display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-display", display: "swap" });
export const metadata: Metadata = {
  title: "prompt-bench",
  description: "Self-hosted LLM benchmark harness — runs locally, keys never leave this machine.",
};

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/dashboard#suites", label: "Suites" },
  { href: "/playground", label: "Playground" },
  { href: "/runs", label: "Runs" },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className={"flex min-h-[100dvh] flex-col font-sans " + plexSans.variable + " " + plexMono.variable + " " + grotesk.variable}>
        <header className="sticky top-0 z-40 border-b border-zinc-800 bg-[#0a0a0b]/90 backdrop-blur">
          <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
            <Link href="/" className="flex items-center gap-2.5 font-display text-base font-semibold tracking-tight text-zinc-50">
              <Logo size={26} />
              <span>prompt<span className="text-emerald-400">-</span>bench</span>
              <span className="ml-1 hidden text-xs font-normal text-zinc-500 sm:inline">
                local LLM benchmarks
              </span>
            </Link>
            <nav className="flex items-center gap-1 text-sm">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="rounded-md px-3 py-1.5 text-zinc-400 transition hover:bg-zinc-800/70 hover:text-zinc-100"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>

        <footer className="border-t border-zinc-800">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-zinc-500 sm:px-6">
            <span>
              prompt-bench · runs locally — keys never leave this machine
            </span>
            <span className="font-mono">localhost only · no telemetry</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
