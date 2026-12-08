import { describe, expect, it } from 'vitest';
import {
  coisaMaisProxima,
  encaixar,
  iconeDePortaEm,
  paraMapa,
  paraTela,
  paredeMaisProxima,
  pontoEm,
  tokenEm,
  type Vista,
} from '../../src/motor';
import { cripta } from './cenas';

const v: Vista = { s: 2, x: 10, y: 20 };

describe('seleção pelo ponteiro', () => {
  it('converte tela ↔ mapa', () => {
    expect(paraTela(v, { x: 100, y: 50 })).toEqual({ x: 210, y: 120 });
    expect(paraMapa(v, { x: 210, y: 120 })).toEqual({ x: 100, y: 50 });
  });

  it('encaixa na ponta de parede a até 10 px de tela', () => {
    const { paredes } = cripta();
    expect(encaixar(v, paredes, { x: 604, y: 102 })).toEqual({ x: 600, y: 100 });
    expect(encaixar(v, paredes, { x: 610, y: 100 })).toEqual({ x: 610, y: 100 });
  });

  it('acha a parede e a porta mais próximas', () => {
    const { paredes } = cripta();
    const naPorta = paraTela(v, { x: 602, y: 350 });
    expect(paredeMaisProxima(v, paredes, naPorta)).toBe(5);
    expect(paredeMaisProxima(v, paredes, paraTela(v, { x: 350, y: 350 }))).toBe(-1);
    expect(paredeMaisProxima(v, paredes, paraTela(v, { x: 350, y: 103 }), true)).toBe(-1);
    expect(iconeDePortaEm(v, paredes, naPorta)).toBe(5);
  });

  it('acha luz/pin pelo raio em px de tela', () => {
    const lista = [{ x: 100, y: 100 }];
    expect(pontoEm(v, lista, { x: 220, y: 230 }, 15)).toBe(0);
    expect(pontoEm(v, lista, { x: 240, y: 230 }, 15)).toBe(-1);
  });

  it('a borracha pega a coisa mais perto', () => {
    const c = {
      ...cripta(),
      objetos: [{ id: 'o', k: 'c' as const, x: 300, y: 300, r: 20 }],
      luzes: [{ x: 400, y: 400, ft: 20, on: true }],
    };
    expect(coisaMaisProxima(v, c, paraTela(v, { x: 321, y: 300 }), true)).toMatchObject({
      tipo: 'objeto',
      i: 0,
    });
    expect(coisaMaisProxima(v, c, paraTela(v, { x: 400, y: 401 }), true)).toMatchObject({
      tipo: 'luz',
      i: 0,
    });
    expect(coisaMaisProxima(v, c, paraTela(v, { x: 250, y: 250 }), true)).toBeNull();
  });

  it('jogador fica por cima da criatura', () => {
    const c = {
      ...cripta(),
      criaturas: [{ id: 'k', name: 'K', kind: 'monster' as const, x: 200, y: 350 }],
    };
    expect(tokenEm(c, 10, { x: 200, y: 350 })).toMatchObject({ jogador: true, i: 0 });
    expect(tokenEm(c, 10, { x: 750, y: 350 })).toBeNull();
    expect(tokenEm(cripta(), 10, { x: 750, y: 350 })).toMatchObject({ jogador: false, i: 0 });
  });
});
