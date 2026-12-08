// Gera os ícones do PWA (public/icone-*.png e public/icone.svg) a partir do mesmo desenho:
// um disco de luz cor de latão sendo engolido pela névoa, sobre o fundo escuro do editor.
// Uso: node scripts/gerar-icones.mjs  (os arquivos gerados vão para o repositório)
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

/** @typedef {{ cx: number, cy: number, r: number }} Circulo */
/** @typedef {{ luz: Circulo, nevoa: Circulo }} Formas */
/** @typedef {[number, number, number]} Cor */

/** @type {Cor} */
const FUNDO = [0x14, 0x11, 0x0d];
/** @type {Cor} */
const LATAO = [0xc3, 0x9a, 0x3c];
/** @type {Cor} */
const NEVOA = [0x2e, 0x24, 0x17];

// Formas em coordenadas 0..1. `margem` encolhe o desenho (ícone "maskable" precisa de zona segura).
/** @param {number} margem @returns {Formas} */
const formas = (margem) => {
  const k = 1 - 2 * margem;
  /** @param {number} v */
  const p = (v) => margem + v * k;
  return {
    luz: { cx: p(0.5), cy: p(0.5), r: 0.3 * k },
    nevoa: { cx: p(0.66), cy: p(0.4), r: 0.26 * k },
  };
};

/** @param {number} x @param {number} y @param {Formas} f @returns {Cor} */
function cor(x, y, f) {
  /** @param {Circulo} c */
  const dentro = (c) => (x - c.cx) ** 2 + (y - c.cy) ** 2 <= c.r ** 2;
  if (dentro(f.nevoa) && dentro(f.luz)) return NEVOA;
  if (dentro(f.luz)) return LATAO;
  return FUNDO;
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

/** @param {number} lado @param {number} margem */
function png(lado, margem) {
  const f = formas(margem);
  const S = 4; // superamostragem para bordas suaves
  const linhas = Buffer.alloc(lado * (lado * 3 + 1));
  for (let y = 0; y < lado; y++) {
    linhas[y * (lado * 3 + 1)] = 0;
    for (let x = 0; x < lado; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < S; sy++)
        for (let sx = 0; sx < S; sx++) {
          const c = cor((x + (sx + 0.5) / S) / lado, (y + (sy + 0.5) / S) / lado, f);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      const o = y * (lado * 3 + 1) + 1 + x * 3;
      linhas[o] = Math.round(r / S / S);
      linhas[o + 1] = Math.round(g / S / S);
      linhas[o + 2] = Math.round(b / S / S);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0);
  ihdr.writeUInt32BE(lado, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco('IHDR', ihdr),
    bloco('IDAT', deflateSync(linhas, { level: 9 })),
    bloco('IEND', Buffer.alloc(0)),
  ]);
}

function svg() {
  const f = formas(0);
  /** @param {Cor} c */
  const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  /** @param {number} v */
  const n = (v) => +(v * 512).toFixed(1);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="96" fill="${hex(FUNDO)}"/>
  <defs><clipPath id="luz"><circle cx="${n(f.luz.cx)}" cy="${n(f.luz.cy)}" r="${n(f.luz.r)}"/></clipPath></defs>
  <circle cx="${n(f.luz.cx)}" cy="${n(f.luz.cy)}" r="${n(f.luz.r)}" fill="${hex(LATAO)}"/>
  <circle cx="${n(f.nevoa.cx)}" cy="${n(f.nevoa.cy)}" r="${n(f.nevoa.r)}" fill="${hex(NEVOA)}" clip-path="url(#luz)"/>
</svg>
`;
}

const pasta = join(import.meta.dirname, '..', 'public');
writeFileSync(join(pasta, 'icone-192.png'), png(192, 0));
writeFileSync(join(pasta, 'icone-512.png'), png(512, 0));
writeFileSync(join(pasta, 'icone-maskable-512.png'), png(512, 0.1));
writeFileSync(join(pasta, 'icone.svg'), svg());
console.log('Ícones gerados em public/.');
