export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#111827" />
      <path d="M18 46V18l28 28V18" fill="none" stroke="#22C55E" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
export function Wordmark() {
  return <div className="flex items-center gap-2.5"><Logo size={30} /><span className="text-lg font-bold tracking-[0.2em]">NEXORA</span></div>;
}
