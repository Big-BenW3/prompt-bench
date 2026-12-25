import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "prompt-bench",
  description: "Self-hosted LLM benchmark harness — runs locally, keys never leave this machine.",
};

const NAV = [
  { href: "/", label: "Dashboard" },
  { href: "/#suites", label: "Suites" },
  { href: "/playground", label: "Playground" },
  { href: "/runs", label: "Runs" },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-40 border-b border-zinc-800 bg-[#0a0a0b]/90 backdrop-blur">
          <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
            <Link href="/" className="font-mono text-base font-semibold tracking-tight">
              prompt<span className="text-emerald-400">-</span>bench
              <span className="ml-2 hidden text-xs font-normal text-zinc-500 sm:inline">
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
