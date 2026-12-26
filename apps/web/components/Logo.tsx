export default function Logo({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className} role="img" aria-label="prompt-bench logo">
      <rect x="2.5" y="2.5" width="59" height="59" rx="14" fill="#0c0c0e" stroke="#3f3f46" strokeWidth="2.5" />
      <polyline points="13,17 31,32 13,47" stroke="#10b981" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <rect x="36" y="42" width="17" height="7" rx="3.5" fill="#e4e4e7" />
    </svg>
  );
}
