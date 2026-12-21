import { memo } from 'react';
const palette = ['#22C55E', '#3B82F6', '#A855F7', '#F59E0B', '#EF4444', '#14B8A6', '#EC4899', '#84CC16'];
function hash(s: string) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }

export const Avatar = memo(function Avatar({ name, userId, hasAvatar, size = 44, group, version }: { name: string; userId?: string; hasAvatar?: boolean; size?: number; group?: boolean; version?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toLocaleUpperCase('tr')).join('') || '?';
  const color = palette[hash(userId ?? name) % palette.length];
  if (hasAvatar && userId) {
    return <img src={`/v1/users/${userId}/avatar?v=${version ?? 0}`} alt="" width={size} height={size} loading="lazy" decoding="async" className="shrink-0 rounded-full bg-card object-cover" style={{ width: size, height: size }} />;
  }
  return (
    <div aria-hidden="true" className="flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-night" style={{ width: size, height: size, background: color, fontSize: size * 0.38 }}>
      {group ? <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="none" stroke="#0B1120" strokeWidth="2"><circle cx="9" cy="8" r="3.2" /><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14c2.5.2 4.4 1.8 5 4.5" /></svg> : initials}
    </div>
  );
});
