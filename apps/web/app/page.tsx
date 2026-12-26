import Link from "next/link";
import GlobeCanvas from "@/components/GlobeCanvas";
import Logo from "@/components/Logo";

export default function HomePage() {
  return (
    <section className="relative -mt-8 flex min-h-[calc(100dvh-3.5rem)] flex-col overflow-hidden">
      <div className="pointer-events-none absolute inset-y-0 right-[-14%] w-[82%] max-w-[840px] [mask-image:radial-gradient(closest-side,black_50%,transparent_97%)] sm:right-[-6%]">
        <GlobeCanvas className="h-full w-full" />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-[#0a0a0b] to-transparent" />
      <div className="relative flex flex-1 flex-col justify-center py-20">
        <div className="hero-rise" style={{ animationDelay: "0ms" }}>
          <Logo size={60} />
        </div>
        <h1 className="mt-8 font-display text-5xl leading-[1.04] font-semibold tracking-tight text-zinc-50 sm:text-7xl">
          <span className="hero-rise block" style={{ animationDelay: "90ms" }}>Clone. Add keys.</span>
          <span className="hero-rise block text-emerald-400" style={{ animationDelay: "200ms" }}>Test every model.</span>
        </h1>
        <p className="hero-rise mt-6 max-w-xl text-lg text-zinc-400" style={{ animationDelay: "320ms" }}>
          prompt-bench runs our owned benchmark suites across any LLMs — measuring time-to-first-token,
          latency, token cost, and JSON schema adherence. Your keys, your machine, your numbers.
        </p>
        <div className="hero-rise mt-9 flex flex-wrap items-center gap-3" style={{ animationDelay: "430ms" }}>
          <Link href="/dashboard" className="rounded-md bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-500">
            Open the bench <span aria-hidden="true">→</span>
          </Link>
          <a href="https://github.com/Big-BenW3/prompt-bench" target="_blank" rel="noreferrer" className="rounded-md border border-zinc-700 bg-zinc-900/70 px-5 py-2.5 text-sm font-medium text-zinc-200 transition hover:border-emerald-500/60 hover:text-emerald-300">
            View on GitHub
          </a>
        </div>
        <div className="hero-rise mt-16 font-mono text-xs text-zinc-500" style={{ animationDelay: "540ms" }}>
          <p className="tabular-nums">
            <span className="text-zinc-200">8</span> suites · <span className="text-zinc-200">56</span> cases · <span className="text-zinc-200">10</span> providers · 0 accounts · 0 telemetry
          </p>
          <p className="mt-2 text-[11px] text-zinc-600">openai · anthropic · google · groq · mistral · openrouter · xai · deepseek · ollama · mock</p>
        </div>
      </div>
    </section>
  );
}
