import { expect, it } from 'vitest';
import { parseRich, plainText } from '../src/core/richtext';
it('biçimlendirme ayrıştırılır', () => {
  expect(parseRich('*kalın* ve _italik_')).toEqual([{ t: 'mark', m: 'b', c: [{ t: 'text', v: 'kalın' }] }, { t: 'text', v: ' ve ' }, { t: 'mark', m: 'i', c: [{ t: 'text', v: 'italik' }] }]);
  expect(parseRich('```a\n*b*```')).toEqual([{ t: 'code', v: 'a\n*b*', block: true }]);
});
it('yanlış eşleşme yapmaz', () => {
  for (const s of ['2 * 3 * 4', 'dosya_adi_uzun', 'a*b*c', '* madde', '***', '||', '`', 'x@y.com', '~', '_ _']) expect(plainText(s)).toBe(s);
  expect(parseRich('https://a.com/x_y_z?q=*1')).toEqual([{ t: 'link', v: 'https://a.com/x_y_z?q=*1' }]);
});
it('gizli metin önizlemede örtülür, bahsetme yalnızca üyelerde', () => {
  expect(plainText('katil ||uşak|| imiş')).toBe('katil ▒▒▒▒ imiş');
  expect(parseRich('@ali @veli', new Set(['ali']))).toEqual([{ t: 'mention', v: '@ali' }, { t: 'text', v: ' @veli' }]);
});
it('uzun ve kötü niyetli girdide takılmaz', () => { const t = Date.now(); parseRich('*a'.repeat(8000)); parseRich('||'.repeat(20000)); parseRich('_x '.repeat(10000)); expect(Date.now() - t).toBeLessThan(1500); });
