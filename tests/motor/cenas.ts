import type { Cena, Parede } from '../../src/motor';

/**
 * A "Cripta de Teste" do seed (fictícia): salão 100..600 × 100..600, porta em x=600 (y 300..400)
 * ligando a uma câmara 600..900 × 250..450. Grid de 50 px.
 */
export function cripta(portaAberta = false): Cena {
  const paredes: Parede[] = [
    { a: [100, 100], b: [600, 100] },
    { a: [600, 100], b: [600, 300] },
    { a: [600, 400], b: [600, 600] },
    { a: [600, 600], b: [100, 600] },
    { a: [100, 600], b: [100, 100] },
    { a: [600, 300], b: [600, 400], door: true, open: portaAberta },
    { a: [600, 250], b: [900, 250] },
    { a: [900, 250], b: [900, 450] },
    { a: [900, 450], b: [600, 450] },
  ];
  return {
    largura: 1000,
    altura: 700,
    paredes,
    objetos: [],
    luzes: [],
    jogadores: [{ x: 200, y: 350 }],
    criaturas: [{ id: 'k1', name: 'Esqueleto', kind: 'monster', x: 750, y: 350, cold: true }],
    pins: [],
    gridPx: 50,
    tochaFt: 40,
  };
}

/** Gerador pseudoaleatório determinístico (mulberry32), para testes reprodutíveis. */
export function aleatorio(semente: number): () => number {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
