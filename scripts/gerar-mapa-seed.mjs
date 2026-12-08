// Gera a imagem FICTÍCIA do mapa do seed (seeds/arquivos/salao.png): o salão 100..600 × 100..600 com porta em
// x=600 (y 300..400) e a câmara 600..900 × 250..450, num grid de 50 px. Mesma planta de seeds/dev.sql.
// Uso: node scripts/gerar-mapa-seed.mjs  (imprime o sha256, que entra na chave do R2 em seeds/dev.sql)
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const L = 1000;
const A = 700;
const ESPESSURA = 4; // metade da espessura das paredes

/** @param {number} x @param {number} y @returns {[number, number, number]} */
function cor(x, y) {
  const naLinha = (/** @type {number} */ v, /** @type {number} */ alvo) =>
    Math.abs(v - alvo) <= ESPESSURA;
  const entre = (/** @type {number} */ v, /** @type {number} */ a, /** @type {number} */ b) =>
    v >= a - ESPESSURA && v <= b + ESPESSURA;
  const porta = naLinha(x, 600) && y > 300 && y < 400;
  const parede =
    !porta &&
    (((naLinha(y, 100) || naLinha(y, 600)) && entre(x, 100, 600)) ||
      ((naLinha(x, 100) || naLinha(x, 600)) && entre(y, 100, 600)) ||
      ((naLinha(y, 250) || naLinha(y, 450)) && entre(x, 600, 900)) ||
      (naLinha(x, 900) && entre(y, 250, 450)));
  if (parede) return [20, 17, 13];
  if (x % 50 === 0 || y % 50 === 0) return [200, 188, 160];
  return [232, 220, 192];
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
/** @param {Buffer} buf */
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = /** @type {number} */ (CRC[(c ^ b) & 0xff]) ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
/** @param {string} tipo @param {Buffer} dados */
function bloco(tipo, dados) {
  const t = Buffer.from(tipo, 'ascii');
  const tam = Buffer.alloc(4);
  tam.writeUInt32BE(dados.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, dados])));
  return Buffer.concat([tam, t, dados, crc]);
}

const linhas = Buffer.alloc(A * (L * 3 + 1));
for (let y = 0; y < A; y++)
  for (let x = 0; x < L; x++) {
    const [r, g, b] = cor(x, y);
    const o = y * (L * 3 + 1) + 1 + x * 3;
    linhas[o] = r;
    linhas[o + 1] = g;
    linhas[o + 2] = b;
  }
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(L, 0);
ihdr.writeUInt32BE(A, 4);
ihdr.set([8, 2, 0, 0, 0], 8);
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  bloco('IHDR', ihdr),
  bloco('IDAT', deflateSync(linhas, { level: 9 })),
  bloco('IEND', Buffer.alloc(0)),
]);
writeFileSync(join(import.meta.dirname, '..', 'seeds', 'arquivos', 'salao.png'), png);
console.log(createHash('sha256').update(png).digest('hex'));
