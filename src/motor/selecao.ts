/**
 * O que está sob o ponteiro do mestre. Porte de `toMap`, `toScr`, `snap`, `segDist`, `nearestWall`, `doorIconAt`,
 * `lightAt`, `pinAt`, `nearestThing` e `hitTok` da v1.
 *
 * As tolerâncias são em pixels de TELA (como na v1), por isso as funções recebem a `Vista` (zoom e deslocamento).
 */
import { celula, raioDaCriatura, type Cena } from './cena';
import type { Criatura, Parede, Ponto, PosicaoJogador, XY } from './tipos';

/** Zoom (`s`) e deslocamento (`x`, `y`) da tela do mestre: tela = mapa × s + (x, y). */
export interface Vista {
  s: number;
  x: number;
  y: number;
}

export const paraMapa = (v: Vista, p: XY): XY => ({ x: (p.x - v.x) / v.s, y: (p.y - v.y) / v.s });
export const paraTela = (v: Vista, m: XY): XY => ({ x: m.x * v.s + v.x, y: m.y * v.s + v.y });
const pontoParaTela = (v: Vista, q: Ponto): XY => paraTela(v, { x: q[0], y: q[1] });

/** Raio de encaixe nas pontas de parede, em px de tela. */
export const RAIO_ENCAIXE = 10;

/** Encaixa o ponto (do mapa) na ponta de parede mais próxima, se houver uma a até 10 px de tela. */
export function encaixar(v: Vista, paredes: readonly Parede[], m: XY): XY {
  const r = RAIO_ENCAIXE / v.s;
  for (const w of paredes)
    for (const q of [w.a, w.b])
      if (Math.hypot(q[0] - m.x, q[1] - m.y) <= r) return { x: q[0], y: q[1] };
  return m;
}

/** Distância em px de tela do ponto `p` (tela) à parede. */
export function distanciaDaParede(v: Vista, p: XY, w: Parede): number {
  const a = pontoParaTela(v, w.a);
  const b = pontoParaTela(v, w.b);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Índice da parede (ou só porta) mais próxima a menos de 12 px de tela; -1 se nenhuma. */
export function paredeMaisProxima(
  v: Vista,
  paredes: readonly Parede[],
  p: XY,
  soPortas = false,
): number {
  let melhor = -1;
  let bd = 12;
  paredes.forEach((w, i) => {
    if (soPortas && !w.door) return;
    const d = distanciaDaParede(v, p, w);
    if (d < bd) {
      bd = d;
      melhor = i;
    }
  });
  return melhor;
}

/** Índice da porta cujo símbolo (no meio dela) está sob o ponteiro; -1 se nenhuma. A de cima vence. */
export function iconeDePortaEm(v: Vista, paredes: readonly Parede[], p: XY): number {
  for (let i = paredes.length - 1; i >= 0; i--) {
    const w = paredes[i]!;
    if (!w.door) continue;
    const a = pontoParaTela(v, w.a);
    const b = pontoParaTela(v, w.b);
    if (Math.hypot(p.x - (a.x + b.x) / 2, p.y - (a.y + b.y) / 2) <= 14) return i;
  }
  return -1;
}

/** Índice do ponto (luz ou pin) sob o ponteiro, dentro de `raio` px de tela; -1 se nenhum. O de cima vence. */
export function pontoEm(v: Vista, lista: readonly XY[], p: XY, raio: number): number {
  for (let i = lista.length - 1; i >= 0; i--) {
    const c = paraTela(v, lista[i]!);
    if (Math.hypot(p.x - c.x, p.y - c.y) <= raio) return i;
  }
  return -1;
}

export type TipoCoisa = 'parede' | 'objeto' | 'luz' | 'pin';

export interface Coisa {
  tipo: TipoCoisa;
  i: number;
  d: number;
}

/** Parede, objeto, luz ou pin mais perto do clique, a menos de 12 px de tela (a borracha apaga qualquer um). */
export function coisaMaisProxima(v: Vista, cena: Cena, p: XY, comPins: boolean): Coisa | null {
  let melhor: Coisa | null = null;
  const testar = (tipo: TipoCoisa, i: number, d: number): void => {
    if (d < 12 && (!melhor || d < melhor.d)) melhor = { tipo, i, d };
  };
  cena.paredes.forEach((w, i) => testar('parede', i, distanciaDaParede(v, p, w)));
  cena.objetos.forEach((o, i) => {
    if (o.k === 'c') {
      const c = paraTela(v, o);
      testar('objeto', i, Math.max(0, Math.hypot(p.x - c.x, p.y - c.y) - o.r * v.s));
    } else {
      const a = paraTela(v, { x: o.x1, y: o.y1 });
      const b = paraTela(v, { x: o.x2, y: o.y2 });
      testar(
        'objeto',
        i,
        Math.hypot(Math.max(a.x - p.x, 0, p.x - b.x), Math.max(a.y - p.y, 0, p.y - b.y)),
      );
    }
  });
  cena.luzes.forEach((l, i) => {
    const c = paraTela(v, l);
    testar('luz', i, Math.hypot(p.x - c.x, p.y - c.y) - 8);
  });
  if (comPins)
    cena.pins.forEach((q, i) => {
      const c = paraTela(v, q);
      testar('pin', i, Math.hypot(p.x - c.x, p.y - c.y) - 12);
    });
  return melhor;
}

/** Raio dos tokens de jogador: `pl` décimos de quadrado de diâmetro (controle "Jogadores"). */
export const raioDoJogador = (c: Cena, pl: number): number =>
  Math.max(4, (celula(c) * pl) / 10 / 2);

export type TokenAtingido =
  { jogador: true; i: number; t: PosicaoJogador } | { jogador: false; i: number; t: Criatura };

/** Token sob o ponto `m` (do mapa). Jogadores ficam por cima das criaturas. */
export function tokenEm(c: Cena, pl: number, m: XY): TokenAtingido | null {
  const rp = raioDoJogador(c, pl) * 1.1;
  for (let i = c.jogadores.length - 1; i >= 0; i--) {
    const t = c.jogadores[i];
    if (t && Math.hypot(t.x - m.x, t.y - m.y) <= rp) return { jogador: true, i, t };
  }
  for (let i = c.criaturas.length - 1; i >= 0; i--) {
    const t = c.criaturas[i]!;
    if (Math.hypot(t.x - m.x, t.y - m.y) <= raioDaCriatura(c, t) * 1.1)
      return { jogador: false, i, t };
  }
  return null;
}
