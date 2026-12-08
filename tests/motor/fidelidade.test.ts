import { describe, expect, it } from 'vitest';
import {
  cruzamentoDoRaio,
  linhaBloqueada,
  poligonoDeVisao,
  segmentosDoObjeto,
  type Objeto,
  type Segmento,
} from '../../src/motor';
import { aleatorio } from './cenas';
import * as v1 from './v1-referencia.js';

// O porte deve dar exatamente o mesmo resultado que o código da v1 em cenas aleatórias.
describe('fidelidade com a v1', () => {
  const sorteia = aleatorio(20261208);
  const n = (max: number) => Math.round(sorteia() * max);
  const segmento = (): Segmento => ({ a: [n(1000), n(1000)], b: [n(1000), n(1000)] });

  it('poligonoDeVisao = visPoly (200 cenas)', () => {
    for (let i = 0; i < 200; i++) {
      const segs = Array.from({ length: 1 + n(30) }, segmento);
      const px = n(1000);
      const py = n(1000);
      const R = 50 + n(900);
      expect(poligonoDeVisao(px, py, R, segs)).toEqual(v1.visPoly(px, py, R, segs));
    }
  });

  it('cruzamentoDoRaio = rayHit e linhaBloqueada = blockedLine (2000 casos)', () => {
    for (let i = 0; i < 2000; i++) {
      const w = segmento();
      const a = sorteia() * 2 * Math.PI;
      const [px, py, x2, y2] = [n(1000), n(1000), n(1000), n(1000)];
      expect(cruzamentoDoRaio(px, py, Math.cos(a), Math.sin(a), w)).toEqual(
        v1.rayHit(px, py, Math.cos(a), Math.sin(a), w),
      );
      expect(linhaBloqueada(px, py, x2, y2, [w])).toBe(v1.blockedLine(px, py, x2, y2, [w]));
    }
  });

  it('segmentosDoObjeto = objSegsOf', () => {
    const objs: Objeto[] = [
      { id: 'c', k: 'c', x: 123, y: 456, r: 37 },
      { id: 'r', k: 'r', x1: 10, y1: 20, x2: 90, y2: 70 },
    ];
    for (const o of objs) {
      const semId = segmentosDoObjeto(o).map(({ a, b }) => ({ a, b }));
      expect(semId).toEqual(v1.objSegsOf(o));
    }
  });
});
