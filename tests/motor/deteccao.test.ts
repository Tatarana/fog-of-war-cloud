import { describe, expect, it } from 'vitest';
import { detectarParedes, limiarOtsu, luminancia } from '../../src/motor';
import { aleatorio } from './cenas';
import * as v1 from './v1-referencia.js';

/** Imagem em tons de cinza com fundo claro e retângulos escuros (traços de parede). */
function planta(w: number, h: number, tracos: [number, number, number, number][], fundo = 230) {
  const lum = new Uint8Array(w * h).fill(fundo);
  for (const [x0, y0, x1, y1] of tracos)
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) lum[y * w + x] = 20;
  return lum;
}

describe('detecção de paredes', () => {
  it('acha as quatro paredes de uma sala desenhada', () => {
    const lum = planta(200, 150, [
      [20, 20, 180, 23],
      [20, 120, 180, 123],
      [20, 20, 23, 123],
      [177, 20, 180, 123],
    ]);
    const segs = detectarParedes(lum, 200, 150, 110, 24, false);
    const horizontais = segs.filter((s) => s.a[1] === s.b[1]);
    const verticais = segs.filter((s) => s.a[0] === s.b[0]);
    expect(horizontais).toHaveLength(2);
    expect(verticais).toHaveLength(2);
    const ys = horizontais.map((s) => s.a[1]).sort((a, b) => a - b);
    // a parede fica no meio do traço (21,5 e 121,5), com a mesma ponderação da v1
    expect(Math.abs(ys[0]! - 21.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(ys[1]! - 121.5)).toBeLessThanOrEqual(1);
  });

  it('com "inverter" acha linhas claras em fundo escuro', () => {
    const escuro = planta(100, 100, [[10, 50, 90, 52]]).map((v) => 255 - v);
    expect(detectarParedes(escuro, 100, 100, 110, 24, true)).toHaveLength(1);
  });

  it('luminância usa os pesos da v1 e trunca', () => {
    expect([...luminancia([255, 255, 255, 255, 10, 20, 30, 255], 2)]).toEqual([255, 18]);
  });

  it('Otsu separa os dois picos do histograma', () => {
    const lum = planta(100, 100, [[0, 0, 99, 30]]);
    const t = limiarOtsu(lum);
    expect(t).toBeGreaterThanOrEqual(20);
    expect(t).toBeLessThan(230);
  });

  it('é idêntica à v1 em plantas aleatórias (60 casos)', () => {
    const sorteia = aleatorio(1208);
    const n = (max: number) => Math.floor(sorteia() * max);
    for (let i = 0; i < 60; i++) {
      const w = 60 + n(140);
      const h = 60 + n(140);
      const tracos: [number, number, number, number][] = Array.from({ length: 1 + n(12) }, () => {
        const x0 = n(w - 5);
        const y0 = n(h - 5);
        return sorteia() < 0.5
          ? [x0, y0, Math.min(w - 1, x0 + n(w)), Math.min(h - 1, y0 + n(5))]
          : [x0, y0, Math.min(w - 1, x0 + n(5)), Math.min(h - 1, y0 + n(h))];
      });
      const lum = planta(w, h, tracos, 150 + n(100));
      const thr = 40 + n(180);
      const min = 4 + n(40);
      const inv = sorteia() < 0.2;
      expect(detectarParedes(lum, w, h, thr, min, inv)).toEqual(
        v1.detectFromLum(lum, w, h, thr, min, inv),
      );
      expect(limiarOtsu(lum)).toBe(v1.otsu(lum));
    }
  });
});
