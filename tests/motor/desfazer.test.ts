import { describe, expect, it } from 'vitest';
import { PilhaDesfazer, fotografarVetor, restaurarVetor, type Parede } from '../../src/motor';

describe('desfazer', () => {
  it('descarta o passo mais antigo depois do limite', () => {
    const p = new PilhaDesfazer<number>(3);
    for (let i = 1; i <= 5; i++) p.empilhar({ tipo: 'nevoa', copia: i });
    expect(p.tamanho).toBe(3);
    expect(p.desempilhar()).toEqual({ tipo: 'nevoa', copia: 5 });
    expect(p.desempilhar()).toEqual({ tipo: 'nevoa', copia: 4 });
    expect(p.desempilhar()).toEqual({ tipo: 'nevoa', copia: 3 });
    expect(p.desempilhar()).toBeUndefined();
  });

  it('a fotografia do vetor é independente do original', () => {
    const paredes: Parede[] = [{ a: [0, 0], b: [1, 1] }];
    const foto = fotografarVetor(paredes, [], [], []);
    paredes.push({ a: [2, 2], b: [3, 3] });
    expect(restaurarVetor(foto).paredes).toEqual([{ a: [0, 0], b: [1, 1] }]);
  });
});
