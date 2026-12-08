import { describe, expect, it } from 'vitest';
import {
  RAIOS_BASE,
  bloqueadores,
  cruzamentoDoRaio,
  distanciaAoSegmento,
  linhaBloqueada,
  objetoVisto,
  poligonoDeVisao,
  pontoNoPoligono,
  segmentosDoObjeto,
  type Objeto,
} from '../../src/motor';
import { cripta } from './cenas';

describe('cruzamentoDoRaio', () => {
  const parede = { a: [10, -5], b: [10, 5] } as const;

  it('mede a distância até a parede à frente', () => {
    expect(cruzamentoDoRaio(0, 0, 1, 0, parede)).toBeCloseTo(10);
  });

  it('ignora parede atrás, ao lado ou paralela', () => {
    expect(cruzamentoDoRaio(0, 0, -1, 0, parede)).toBeNull();
    expect(cruzamentoDoRaio(0, 20, 1, 0, parede)).toBeNull();
    expect(cruzamentoDoRaio(0, 0, 0, 1, parede)).toBeNull();
  });
});

describe('poligonoDeVisao', () => {
  it('sem paredes, é um círculo de raio R com os raios base', () => {
    const poly = poligonoDeVisao(50, 50, 30, []);
    expect(poly).toHaveLength(RAIOS_BASE);
    for (const [x, y] of poly) expect(Math.hypot(x - 50, y - 50)).toBeCloseTo(30);
  });

  it('os vértices saem em ordem de ângulo', () => {
    const poly = poligonoDeVisao(200, 350, 2000, bloqueadores(cripta()));
    const angulos = poly.map(
      ([x, y]) => (Math.atan2(y - 350, x - 200) + 2 * Math.PI) % (2 * Math.PI),
    );
    const ordenados = [...angulos].sort((a, b) => a - b);
    expect(angulos.map((a) => a.toFixed(6))).toEqual(ordenados.map((a) => a.toFixed(6)));
  });

  it('porta fechada esconde a câmara; aberta, mostra', () => {
    const dentroDaCamara = { x: 750, y: 350 };
    const fechada = poligonoDeVisao(200, 350, 2000, bloqueadores(cripta(false)));
    const aberta = poligonoDeVisao(200, 350, 2000, bloqueadores(cripta(true)));
    expect(pontoNoPoligono(dentroDaCamara, fechada)).toBe(false);
    expect(pontoNoPoligono(dentroDaCamara, aberta)).toBe(true);
    expect(pontoNoPoligono({ x: 400, y: 200 }, fechada)).toBe(true);
  });

  it('nunca atravessa paredes: todo vértice fica dentro do salão quando a porta está fechada', () => {
    for (const [x, y] of poligonoDeVisao(300, 300, 5000, bloqueadores(cripta()))) {
      expect(x).toBeGreaterThanOrEqual(100 - 1e-6);
      expect(x).toBeLessThanOrEqual(600 + 1e-6);
      expect(y).toBeGreaterThanOrEqual(100 - 1e-6);
      expect(y).toBeLessThanOrEqual(600 + 1e-6);
    }
  });
});

describe('objetos', () => {
  const coluna: Objeto = { id: 'col', k: 'c', x: 300, y: 300, r: 20 };
  const bloco: Objeto = { id: 'blo', k: 'r', x1: 0, y1: 0, x2: 10, y2: 20 };

  it('viram 16 segmentos (coluna) ou 4 (bloco), marcados com o id', () => {
    expect(segmentosDoObjeto(coluna)).toHaveLength(16);
    expect(segmentosDoObjeto(bloco)).toHaveLength(4);
    expect(segmentosDoObjeto(bloco).every((s) => s.oid === 'blo')).toBe(true);
  });

  it('a coluna faz sombra, mas ela mesma é vista', () => {
    const segs = segmentosDoObjeto(coluna);
    expect(linhaBloqueada(200, 300, 400, 300, segs)).toBe(true);
    expect(objetoVisto(coluna, { x: 200, y: 300 }, 500, segs)).toBe(true);
  });

  it('a coluna fora de alcance ou atrás de uma parede não é vista', () => {
    const segs = [...segmentosDoObjeto(coluna), { a: [250, 200], b: [250, 400] } as const];
    expect(objetoVisto(coluna, { x: 200, y: 300 }, 50, segmentosDoObjeto(coluna))).toBe(false);
    expect(objetoVisto(coluna, { x: 200, y: 300 }, 500, segs)).toBe(false);
  });
});

describe('linhaBloqueada', () => {
  it('pontos a menos de 1 px nunca se bloqueiam', () => {
    expect(linhaBloqueada(0, 0, 0.5, 0, [{ a: [0.2, -1], b: [0.2, 1] }])).toBe(false);
  });
});

describe('distanciaAoSegmento', () => {
  it('mede até o ponto mais próximo do segmento, inclusive as pontas', () => {
    expect(distanciaAoSegmento({ x: 5, y: 3 }, [0, 0], [10, 0])).toBeCloseTo(3);
    expect(distanciaAoSegmento({ x: 13, y: 4 }, [0, 0], [10, 0])).toBeCloseTo(5);
  });
});
