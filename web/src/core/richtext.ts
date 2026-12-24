// Mesaj biçimlendirme: *kalın* _italik_ ~üstü çizili~ `kod` ```blok``` ||gizli||, bağlantı ve @bahsetme.
// Çıktı düz bir ağaçtır; hiçbir zaman HTML üretilmez.
export type Mark = 'b' | 'i' | 's' | 'spoiler';
export type Node = { t: 'text'; v: string } | { t: 'code'; v: string; block?: boolean } | { t: 'link'; v: string } | { t: 'mention'; v: string } | { t: 'mark'; m: Mark; c: Node[] };

const LINK = /https?:\/\/[^\s<]+[^\s<.,:;"')\]*_~|]/y;
const MENTION = /@[a-z0-9_.]{2,31}[a-z0-9_]/iy;
const MARKS: [string, Mark][] = [['||', 'spoiler'], ['*', 'b'], ['_', 'i'], ['~', 's']];
const word = (c?: string) => !!c && /[\p{L}\p{N}]/u.test(c);

export function parseRich(s: string, mentions?: Set<string>, depth = 0): Node[] {
  const out: Node[] = []; let buf = ''; let i = 0; const dead: Record<string, number> = {};
  const flush = () => { if (buf) { out.push({ t: 'text', v: buf }); buf = ''; } };
  while (i < s.length) {
    const c = s[i];
    if (c === '`') {
      const block = s.startsWith('```', i), d = block ? '```' : '`';
      const end = i < (dead[d] ?? 0) ? -1 : s.indexOf(d, i + d.length); if (end < 0) dead[d] = s.length;
      const v = end > 0 ? s.slice(i + d.length, end) : '';
      if (v.trim() && (block || !v.includes('\n'))) { flush(); out.push({ t: 'code', v: block ? v.replace(/^\n|\n$/g, '') : v, block }); i = end + d.length; continue; }
    }
    if (c === 'h') { LINK.lastIndex = i; const m = LINK.exec(s); if (m) { flush(); out.push({ t: 'link', v: m[0] }); i += m[0].length; continue; } }
    if (c === '@' && mentions?.size && !word(s[i - 1])) {
      MENTION.lastIndex = i; const m = MENTION.exec(s);
      if (m && mentions.has(m[0].slice(1).toLowerCase())) { flush(); out.push({ t: 'mention', v: m[0] }); i += m[0].length; continue; }
    }
    const mk = depth < 4 ? MARKS.find(([d]) => s.startsWith(d, i)) : undefined;
    if (mk) {
      const [d, m] = mk;
      // Açılış: önünde harf/rakam yok, ardında boşluk yok. Kapanış: önünde boşluk yok, ardında harf/rakam yok.
      const nx = s[i + d.length];
      if (!word(s[i - 1]) && nx && !/\s/.test(nx) && nx !== d[0]) {
        // Kapanış aynı satırda aranır (gizli metin hariç); bulunamadığı aralık not edilir ki uzun metinde yeniden taranmasın
        let end = -1;
        if (i >= (dead[d] ?? 0)) {
          const nl = m === 'spoiler' ? -1 : s.indexOf('\n', i), lim = nl < 0 ? s.length : nl;
          end = s.indexOf(d, i + d.length + 1);
          while (end > 0 && end < lim && (/\s/.test(s[end - 1]) || word(s[end + d.length]))) end = s.indexOf(d, end + 1);
          if (end < 0 || end >= lim) { end = -1; dead[d] = lim; }
        }
        const inner = end > 0 ? s.slice(i + d.length, end) : '';
        if (inner) { flush(); out.push({ t: 'mark', m, c: parseRich(inner, mentions, depth + 1) }); i = end + d.length; continue; }
      }
    }
    buf += c; i++;
  }
  flush();
  return out;
}
/** Önizleme/bildirim için düz metin; gizli (spoiler) bölümler örtülür. Biçim yoksa hızlı dönüş. */
export function plainText(s: string): string {
  if (!/[*_~`]|\|\|/.test(s)) return s;
  const f = (ns: Node[]): string => ns.map((n) => (n.t === 'mark' ? (n.m === 'spoiler' ? '▒▒▒▒' : f(n.c)) : n.v)).join('');
  return f(parseRich(s));
}
