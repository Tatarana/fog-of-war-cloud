/**
 * Pilha de desfazer com limite (v1: `UNDO_MAX` = 8). Guarda dois tipos de passo, como a v1:
 * uma cópia da névoa (pincel, retângulo, revelar/cobrir tudo) ou o vetor do mapa (paredes, objetos, luzes e pins).
 */
import type { LuzFixa, Objeto, Parede, Pin } from './tipos';

export const LIMITE_DESFAZER = 8;

/** Paredes, objetos, luzes e pins de um mapa, serializados (a v1 guarda como JSON). */
export interface VetorDoMapa {
  paredes: string;
  objetos: string;
  luzes: string;
  pins: string;
}

export type PassoDesfazer<N> = { tipo: 'nevoa'; copia: N } | { tipo: 'vetor'; vetor: VetorDoMapa };

export function fotografarVetor(
  paredes: readonly Parede[],
  objetos: readonly Objeto[],
  luzes: readonly LuzFixa[],
  pins: readonly Pin[],
): VetorDoMapa {
  return {
    paredes: JSON.stringify(paredes),
    objetos: JSON.stringify(objetos),
    luzes: JSON.stringify(luzes),
    pins: JSON.stringify(pins),
  };
}

export function restaurarVetor(v: VetorDoMapa): {
  paredes: Parede[];
  objetos: Objeto[];
  luzes: LuzFixa[];
  pins: Pin[];
} {
  return {
    paredes: JSON.parse(v.paredes) as Parede[],
    objetos: JSON.parse(v.objetos) as Objeto[],
    luzes: JSON.parse(v.luzes) as LuzFixa[],
    pins: JSON.parse(v.pins) as Pin[],
  };
}

export class PilhaDesfazer<N> {
  private readonly passos: PassoDesfazer<N>[] = [];

  constructor(private readonly limite = LIMITE_DESFAZER) {}

  get tamanho(): number {
    return this.passos.length;
  }

  empilhar(passo: PassoDesfazer<N>): void {
    this.passos.push(passo);
    if (this.passos.length > this.limite) this.passos.shift();
  }

  desempilhar(): PassoDesfazer<N> | undefined {
    return this.passos.pop();
  }

  /** O último passo, sem tirar da pilha. */
  topo(): PassoDesfazer<N> | undefined {
    return this.passos[this.passos.length - 1];
  }

  limpar(): void {
    this.passos.length = 0;
  }
}
