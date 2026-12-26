"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import Logo from "./Logo";

const APP_NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/dashboard#suites", label: "Suites" },
  { href: "/playground", label: "Playground" },
  { href: "/runs", label: "Runs" },
];

/**
 * App shell: the landing page (/) gets the light hero chrome (white header,
 * no footer, full-width main); every app route keeps the dark shell.
 */
export default function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const landing = pathname === "/";

  if (landing) {
    return (
      <div className="flex min-h-[100dvh] flex-col bg-white text-zinc-900">
        <header className="relative z-40">
          <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-4 sm:px-6">
            <Link href="/" className="flex items-center gap-2.5">
              <Logo size={30} variant="dark" />
              <span className="font-display text-lg font-semibold tracking-tight text-zinc-900">
                prompt<span className="text-violet-600">-</span>bench
              </span>
            </Link>
            <nav className="hidden items-center gap-8 text-sm font-medium text-zinc-600 md:flex">
              <Link href="/dashboard#suites" className="transition hover:text-zinc-900">Suites</Link>
              <Link href="/playground" className="transition hover:text-zinc-900">Playground</Link>
              <Link href="/runs" className="transition hover:text-zinc-900">Runs</Link>
              <a href="https://github.com/Big-BenW3/prompt-bench" target="_blank" rel="noreferrer" className="transition hover:text-zinc-900">GitHub</a>
            </nav>
            <div className="flex items-center gap-2.5">
              <Link href="/dashboard" className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:border-zinc-300 hover:text-zinc-900">Dashboard</Link>
              <Link href="/dashboard" className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white shadow-[0_10px_28px_-8px_rgba(124,58,237,0.65)] transition hover:bg-violet-500">Get Started</Link>
            </div>
          </div>
        </header>
        <main className="w-full flex-1">{children}</main>
      </div>
    );
  }

  return (
    <div className="dot-grid flex min-h-[100dvh] flex-col bg-zinc-50">
      <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 font-display text-base font-semibold tracking-tight text-zinc-900">
            <Logo size={26} variant="dark" />
            <span>prompt<span className="text-emerald-400">-</span>bench</span>
            <span className="ml-1 hidden text-xs font-normal text-zinc-500 sm:inline">local LLM benchmarks</span>
          </Link>
          <nav className="flex items-center gap-1 text-sm">
            {APP_NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-lg px-3 py-1.5 text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="page-enter mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      <footer className="border-t border-zinc-200 bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-zinc-500 sm:px-6">
          <span>prompt-bench · runs locally — keys never leave this machine</span>
          <span className="font-mono">localhost only · no telemetry</span>
        </div>
      </footer>
    </div>
  );
}
