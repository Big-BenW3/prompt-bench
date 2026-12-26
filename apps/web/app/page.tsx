import Link from "next/link";
import DottedNetwork from "@/components/DottedNetwork";
import Logo from "@/components/Logo";

/*
 * Landing hero — a faithful recreation of a reference composition:
 * white dot-grid field, dotted constellation arcs radiating from the
 * center logo tile, tilted floating product cards at the edges, provider
 * tiles along the bottom, centered headline + violet CTA.
 */
function Float({
  className = "",
  delay = "0s",
  rotate = "",
  children,
}: {
  className?: string;
  delay?: string;
  rotate?: string;
  children: React.ReactNode;
}) {
  return (
    <div aria-hidden="true" className={"pointer-events-none absolute z-[1] hidden lg:block " + rotate + " " + className}>
      <div className="hero-float" style={{ animationDelay: delay }}>
        {children}
      </div>
    </div>
  );
}

function MiniCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-white px-3.5 py-3 shadow-[0_14px_36px_-12px_rgba(17,17,19,0.22)] ring-1 ring-zinc-900/5">
      <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">{label}</p>
      <p className="mt-0.5 font-display text-lg leading-tight font-semibold text-zinc-900 tabular-nums">{value}</p>
      {sub && <p className="text-[11px] text-zinc-500">{sub}</p>}
    </div>
  );
}

function BarRow({ label, pct, value, tone }: { label: string; pct: number; value: string; tone?: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-28 truncate font-mono text-[11px] text-zinc-600">{label}</span>
      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-zinc-100">
        <span className={"block h-full rounded-full " + (tone ?? "bg-emerald-500")} style={{ width: pct + "%" }} />
      </span>
      <span className="ml-auto font-mono text-[11px] text-zinc-500 tabular-nums">{value}</span>
    </div>
  );
}

const PROVIDER_TILES = [
  { label: "OpenAI", glyph: "O", cls: "text-zinc-900" },
  { label: "Anthropic", glyph: "A", cls: "text-[#c75b39]" },
  { label: "Google", glyph: "G", cls: "text-blue-500" },
  { label: "Groq", glyph: "g", cls: "text-orange-500" },
  { label: "xAI", glyph: "X", cls: "text-zinc-900" },
  { label: "DeepSeek", glyph: "D", cls: "text-blue-600" },
];

const AVATARS = [
  { init: "O", bg: "#111827" },
  { init: "A", bg: "#c75b39" },
  { init: "G", bg: "#2563eb" },
  { init: "M", bg: "#f97316" },
  { init: "X", bg: "#111827" },
  { init: "D", bg: "#0284c7" },
];

export default function HomePage() {
  return (
    <section className="relative flex min-h-[calc(100dvh-4rem)] flex-col overflow-hidden bg-white [background-image:radial-gradient(circle,#e9e9ee_1px,transparent_1px)] [background-size:22px_22px]">
      <DottedNetwork className="absolute inset-0 h-full w-full" />

      {/* Floating cards — top corners */}
      <Float className="top-[6%] left-[3.5%]" rotate="rotate-[-5deg]">
        <MiniCard label="TTFT p50" value="42ms" sub="gpt-4o-mini" />
      </Float>
      <Float className="top-[12%] left-[12%]" rotate="rotate-[4deg]" delay="0.8s">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-600 shadow-[0_12px_28px_-8px_rgba(124,58,237,0.6)]">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="white" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" /></svg>
        </div>
      </Float>
      <Float className="top-[6%] right-[4%]" rotate="rotate-[4deg]" delay="0.4s">
        <MiniCard label="Owned suites" value="56 cases" sub="8 suites · v1" />
      </Float>

      {/* Floating cards — mid edges */}
      <Float className="top-[37%] left-[1.5%]" rotate="rotate-[3deg]" delay="1.2s">
        <div className="flex items-center gap-2.5 rounded-xl bg-white px-3.5 py-3 shadow-[0_14px_36px_-12px_rgba(17,17,19,0.22)] ring-1 ring-zinc-900/5">
          <div> 
            <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">JSON Schema</p>
            <p className="text-sm font-medium text-zinc-800">strict adherence</p>
          </div>
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 ring-1 ring-emerald-200">pass</span>
        </div>
      </Float>
      <Float className="top-[39%] right-[2%]" rotate="rotate-[-3deg]" delay="0.6s">
        <MiniCard label="Providers" value="10 ready" sub="keys stay local" />
      </Float>

      {/* Floating window — bottom left (live run mock) */}
      <Float className="bottom-[5%] left-[-1.5%]" rotate="rotate-[-5deg]">
        <div className="w-[330px] rounded-2xl bg-white p-4 shadow-[0_26px_60px_-16px_rgba(17,17,19,0.28)] ring-1 ring-zinc-900/5">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-200" />
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-200" />
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-200" />
            <span className="ml-2 font-mono text-[11px] text-zinc-500">latency-ttft · live</span>
            <span className="ml-auto rounded-md bg-violet-600 px-2 py-0.5 text-[10px] font-semibold text-white">Running</span>
          </div>
          <div className="mt-3.5 space-y-2.5">
            <BarRow label="count-001" pct={70} value="42ms" />
            <BarRow label="primes-005" pct={62} value="38ms" />
            <BarRow label="poem-003" pct={84} value="51ms" />
          </div>
          <div className="mt-3.5 flex justify-between border-t border-zinc-100 pt-2.5 font-mono text-[11px] text-zinc-400 tabular-nums">
            <span>36/54 passing</span>
            <span>$0.0000</span>
          </div>
        </div>
      </Float>

      {/* Floating card — bottom left overlap (recent runs) */}
      <Float className="bottom-[-1%] left-[10%] z-[2]" rotate="rotate-[3deg]" delay="1.6s">
        <div className="w-[260px] rounded-2xl bg-white p-4 shadow-[0_22px_50px_-14px_rgba(17,17,19,0.26)] ring-1 ring-zinc-900/5">
          <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">Recent runs</p>
          <div className="mt-2.5 space-y-2 font-mono text-[11px] tabular-nums">
            <div className="flex justify-between"><span className="text-zinc-600">my4c5yml</span><span className="text-zinc-400">66.7%</span></div>
            <div className="flex justify-between"><span className="text-zinc-600">my2czv6e</span><span className="text-emerald-600">100%</span></div>
            <div className="flex justify-between"><span className="text-zinc-600">my2cukku</span><span className="text-emerald-600">100%</span></div>
          </div>
        </div>
      </Float>

      {/* Floating windows — bottom right (suite scores) */}
      <Float className="right-[10%] bottom-[15%]" rotate="rotate-[-3deg]" delay="0.9s">
        <div className="w-[240px] rounded-2xl bg-white p-4 shadow-[0_20px_48px_-14px_rgba(17,17,19,0.24)] ring-1 ring-zinc-900/5">
          <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">Suites</p>
          <div className="mt-2.5 space-y-2 font-mono text-[11px]">
            <div className="flex justify-between"><span className="text-zinc-700">latency-ttft</span><span className="text-zinc-400">6 cases</span></div>
            <div className="flex justify-between"><span className="text-zinc-700">json-schema</span><span className="text-zinc-400">10 cases</span></div>
            <div className="flex justify-between"><span className="text-zinc-700">coding</span><span className="text-zinc-400">8 cases</span></div>
          </div>
        </div>
      </Float>
      <Float className="right-[1%] bottom-[4%]" rotate="rotate-[4deg]" delay="0.3s">
        <div className="w-[300px] rounded-2xl bg-white p-4 shadow-[0_26px_60px_-16px_rgba(17,17,19,0.28)] ring-1 ring-zinc-900/5">
          <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">Suite scores</p>
          <div className="mt-3 space-y-2.5">
            <BarRow label="latency" pct={100} value="100%" tone="bg-violet-500" />
            <BarRow label="json-schema" pct={87} value="87%" tone="bg-violet-500" />
            <BarRow label="reasoning" pct={75} value="75%" tone="bg-violet-500" />
            <BarRow label="coding" pct={62} value="62%" tone="bg-violet-500" />
          </div>
        </div>
      </Float>

      {/* Center column */}
      <div className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-20 text-center">
        <div className="hero-rise rounded-[22px] bg-white p-4 shadow-[0_20px_55px_-14px_rgba(17,17,19,0.25)] ring-1 ring-zinc-900/5">
          <Logo size={54} variant="light" />
        </div>
        <h1 className="mt-8 font-display text-5xl leading-[1.05] font-semibold tracking-tight sm:text-6xl lg:text-7xl">
          <span className="hero-rise block text-zinc-900" style={{ animationDelay: "90ms" }}>Clone. Add keys.</span>
          <span className="hero-rise block text-violet-600" style={{ animationDelay: "200ms" }}>Test every model.</span>
        </h1>
        <p className="hero-rise mt-5 max-w-xl text-base text-zinc-500 sm:text-lg" style={{ animationDelay: "320ms" }}>
          prompt-bench runs owned benchmark suites across any LLM — TTFT, latency, cost, and
          <span className="block">JSON adherence in one place. Your keys. Your machine. Automated.</span>
        </p>
        <div className="hero-rise mt-7 flex items-center justify-center" style={{ animationDelay: "420ms" }}>
          <div className="flex -space-x-2" aria-hidden="true">
            {AVATARS.map((av) => (
              <span key={av.init} className="flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold text-white ring-2 ring-white" style={{ backgroundColor: av.bg }}>
                {av.init}
              </span>
            ))}
          </div>
          <p className="ml-3 text-sm text-zinc-500">10 providers supported · MIT licensed</p>
        </div>
        <div className="hero-rise mt-7" style={{ animationDelay: "520ms" }}>
          <Link href="/dashboard" className="inline-block rounded-xl bg-violet-600 px-7 py-3.5 text-sm font-semibold text-white shadow-[0_16px_40px_-8px_rgba(124,58,237,0.55)] transition hover:bg-violet-500">
            Run Your First Benchmark
          </Link>
          <p className="mt-3.5 text-sm text-zinc-400">No account. No cloud. Keys stay local.</p>
        </div>
      </div>

      {/* Provider tiles */}
      <div className="relative z-10 hidden justify-center gap-3 pb-9 sm:flex" aria-hidden="true">
        {PROVIDER_TILES.map((t, i) => (
          <span key={t.label} className={"hero-float flex h-11 w-11 items-center justify-center rounded-xl bg-white font-display text-lg font-bold shadow-[0_10px_26px_-8px_rgba(17,17,19,0.3)] ring-1 ring-zinc-900/5 " + t.cls + (i % 2 ? " rotate-[5deg]" : " rotate-[-5deg]")} style={{ animationDelay: (i * 0.45) + "s" }} title={t.label}>
            {t.glyph}
          </span>
        ))}
      </div>
    </section>
  );
}
