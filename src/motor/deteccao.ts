/**
 * Detecção automática de paredes (experimental, como na v1). Porte de `detectFromLum`, `otsu` e do cálculo de
 * luminância de `prepareDetect`.
 *
 * Funciona melhor em mapas de linhas escuras sobre fundo claro. Acha trechos horizontais e verticais nas bordas
 * dos traços escuros; paredes diagonais e portas ficam por conta do mestre.
 */
import type { Ponto } from './tipos';

export interface TrechoDetectado {
  a: Ponto;
  b: Ponto;
}

/** Lado maior da imagem reduzida usada na detecção (v1: 1200). */
export const LADO_MAX_DETECCAO = 1200;

/** Acima disso a v1 desiste e pede para ajustar os controles. */
export const MAX_TRECHOS = 4000;

/** Luminância (0–255, truncada) de cada pixel de um buffer RGBA. */
export function luminancia(rgba: ArrayLike<number>, pixels: number): Uint8Array {
  const lum = new Uint8Array(pixels);
  for (let i = 0; i < pixels; i++)
    lum[i] = 0.299 * rgba[4 * i]! + 0.587 * rgba[4 * i + 1]! + 0.114 * rgba[4 * i + 2]!;
  return lum;
}

interface Corrida {
  p: number;
  s: number;
  e: number;
}

const GAP = 2;
const TOL = 4;
const MAXT = 10;

/**
 * Trechos de parede em coordenadas da imagem `largura` × `altura` (a reduzida, não a do mapa).
 * `limiar`: luminância que separa traço de fundo; `comprimentoMin`: em px; `inverter`: linhas claras em fundo escuro.
 */
export function detectarParedes(
  lum: ArrayLike<number>,
  largura: number,
  altura: number,
  limiar: number,
  comprimentoMin: number,
  inverter: boolean,
): TrechoDetectado[] {
  const w = largura;
  const h = altura;
  const B = new Uint8Array(w * h);
  const E = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) B[i] = (inverter ? lum[i]! > limiar : lum[i]! < limiar) ? 1 : 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (B[i] && (!B[i - 1] || !B[i + 1] || !B[i - w] || !B[i + w])) E[i] = 1;
    }

  const corridas = (horizontal: boolean): Corrida[] => {
    const out: Corrida[] = [];
    const n1 = horizontal ? h : w;
    const n2 = horizontal ? w : h;
    for (let p = 0; p < n1; p++) {
      let st = -1;
      let last = -9;
      for (let q = 0; q < n2; q++) {
        if (E[horizontal ? p * w + q : q * w + p]) {
          if (st < 0) st = q;
          last = q;
        } else if (st >= 0 && q - last > GAP) {
          if (last - st + 1 >= comprimentoMin) out.push({ p, s: st, e: last });
          st = -1;
        }
      }
      if (st >= 0 && last - st + 1 >= comprimentoMin) out.push({ p, s: st, e: last });
    }
    return out;
  };

  // Junta as bordas dos dois lados de um traço (e traços grossos) numa só parede.
  const agrupar = (rs: Corrida[]): Corrida[] => {
    rs.sort((a, b) => a.p - b.p || a.s - b.s);
    const G: { p0: number; pEnd: number; sum: number; w: number; s: number; e: number }[] = [];
    for (const r of rs) {
      let g: (typeof G)[number] | null = null;
      for (let i = G.length - 1, n = 0; i >= 0 && n < 60; i--, n++) {
        const o = G[i]!;
        const ov = Math.min(r.e, o.e) - Math.max(r.s, o.s);
        if (
          r.p - o.pEnd <= TOL &&
          r.p - o.p0 <= MAXT &&
          ov >= 0.5 * Math.min(r.e - r.s, o.e - o.s)
        ) {
          g = o;
          break;
        }
      }
      const len = r.e - r.s + 1;
      if (g) {
        g.pEnd = r.p;
        g.sum += r.p * len;
        g.w += len;
        g.s = Math.min(g.s, r.s);
        g.e = Math.max(g.e, r.e);
      } else G.push({ p0: r.p, pEnd: r.p, sum: r.p * len, w: len, s: r.s, e: r.e });
    }
    return G.map((g) => ({ p: g.sum / g.w, s: g.s, e: g.e }));
  };

  const segs: TrechoDetectado[] = [];
  for (const g of agrupar(corridas(true))) segs.push({ a: [g.s - TOL, g.p], b: [g.e + TOL, g.p] });
  for (const g of agrupar(corridas(false))) segs.push({ a: [g.p, g.s - TOL], b: [g.p, g.e + TOL] });
  return segs;
}

/** Limiar de Otsu sobre a luminância: ponto de partida do controle "limiar de escuro". */
export function limiarOtsu(lum: ArrayLike<number>): number {
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < lum.length; i++) hist[lum[i]!]!++;
  let sum = 0;
  const tot = lum.length;
  for (let t = 0; t < 256; t++) sum += t * hist[t]!;
  let sumB = 0;
  let wB = 0;
  let melhor = 0;
  let limiar = 110;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]!;
    if (!wB) continue;
    const wF = tot - wB;
    if (!wF) break;
    sumB += t * hist[t]!;
    const d = sumB / wB - (sum - sumB) / wF;
    const v = wB * wF * d * d;
    if (v > melhor) {
      melhor = v;
      limiar = t;
    }
  }
  return limiar;
}
