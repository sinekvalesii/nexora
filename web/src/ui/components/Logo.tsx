/** Nexora işareti: köşeli konuşma balonu içinde N harfi. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M12 4h24a8 8 0 0 1 8 8v18a8 8 0 0 1-8 8H20l-8.2 6.3c-.7.5-1.8 0-1.8-.9V38H12a8 8 0 0 1-8-8V12a8 8 0 0 1 8-8Z" fill="#22C55E" />
      <path d="M17 28V14l14 14V14" fill="none" stroke="#0B1120" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
export function Wordmark({ size = 30 }: { size?: number }) {
  return <div className="flex items-center gap-2.5"><Logo size={size} /><span className="text-[22px] font-semibold tracking-[-0.01em]">Nexora</span></div>;
}
