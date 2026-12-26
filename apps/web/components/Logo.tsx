export type LogoVariant = "app" | "light" | "dark";

/**
 * prompt-bench mark: a `>_` prompt glyph. Variants: "app" (dark tile,
 * emerald chevron — used in the dark app shell), "light" (white tile,
 * black chevron, violet cursor — landing hero tile), "dark" (black tile,
 * white chevron — landing header).
 */
export default function Logo({
  size = 28,
  variant = "app",
  className = "",
}: {
  size?: number;
  variant?: LogoVariant;
  className?: string;
}) {
  const tile = variant === "light" ? "#ffffff" : "#0c0c0e";
  const stroke = variant === "light" ? "#e4e4e7" : variant === "dark" ? "#111113" : "#3f3f46";
  const chevron = variant === "light" ? "#111113" : variant === "dark" ? "#ffffff" : "#10b981";
  const cursor = variant === "app" ? "#e4e4e7" : "#7c3aed";
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className} role="img" aria-label="prompt-bench logo">
      <rect x="2.5" y="2.5" width="59" height="59" rx="14" fill={tile} stroke={stroke} strokeWidth="2.5" />
      <polyline points="13,17 31,32 13,47" stroke={chevron} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <rect x="36" y="42" width="17" height="7" rx="3.5" fill={cursor} />
    </svg>
  );
}
