// Derleme sonrası statik dosyaları Brotli ve gzip ile önceden sıkıştırır.
// Sunucu (@fastify/static preCompressed) tarayıcının desteklediği sürümü doğrudan gönderir.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';

const root = new URL('../dist/', import.meta.url).pathname;
let saved = 0;
const walk = (d) => readdirSync(d).forEach((f) => {
  const p = join(d, f);
  if (statSync(p).isDirectory()) return walk(p);
  if (!/\.(js|css|html|svg|webmanifest|json)$/.test(f) || statSync(p).size < 1024) return;
  const buf = readFileSync(p);
  const br = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
  writeFileSync(p + '.br', br); writeFileSync(p + '.gz', gzipSync(buf, { level: 9 }));
  saved += buf.length - br.length;
});
walk(root);
console.log(`ön sıkıştırma tamam: ${(saved / 1024).toFixed(0)} KB tasarruf (brotli)`);
