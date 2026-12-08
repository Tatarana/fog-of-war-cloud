/**
 * Geometria da visão: raios, polígono de visibilidade e linha de visão.
 * Porte fiel de `rayHit`, `visPoly`, `objSegsOf`, `blockedLine` e `objSeen` da v1. Funções puras.
 */
import type { Objeto, Ponto, Segmento, XY } from './tipos';

const TAU = 2 * Math.PI;
const normalizar = (a: number): number => ((a % TAU) + TAU) % TAU;

/** Raios fixos do polígono de visibilidade, além dos que miram as pontas dos segmentos. */
export const RAIOS_BASE = 64;

/**
 * Distância `t` ao longo do raio (px, py) + t·(dx, dy) até cruzar o segmento `w`, ou `null` se não cruza.
 * Com (dx, dy) unitário, `t` é a distância em pixels.
 */
export function cruzamentoDoRaio(
  px: number,
  py: number,
  dx: number,
  dy: number,
  w: Segmento,
): number | null {
  const [x1, y1] = w.a;
  const ex = w.b[0] - x1;
  const ey = w.b[1] - y1;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((x1 - px) * ey - (y1 - py) * ex) / den;
  const u = ((x1 - px) * dy - (y1 - py) * dx) / den;
  return t >= 0 && u >= 0 && u <= 1 ? t : null;
}

/**
 * Polígono do que se vê a partir de (px, py) até a distância R, cortado pelos segmentos.
 * Os vértices saem em ordem crescente de ângulo, prontos para preencher.
 */
export function poligonoDeVisao(
  px: number,
  py: number,
  R: number,
  segs: readonly Segmento[],
): Ponto[] {
  const perto = segs.filter(
    (w) =>
      Math.max(w.a[0], w.b[0]) >= px - R &&
      Math.min(w.a[0], w.b[0]) <= px + R &&
      Math.max(w.a[1], w.b[1]) >= py - R &&
      Math.min(w.a[1], w.b[1]) <= py + R,
  );
  const angulos: number[] = [];
  for (let k = 0; k < RAIOS_BASE; k++) angulos.push((k * Math.PI) / (RAIOS_BASE / 2));
  for (const w of perto) {
    for (const q of [w.a, w.b]) {
      const a = Math.atan2(q[1] - py, q[0] - px);
      angulos.push(normalizar(a - 1e-4), normalizar(a), normalizar(a + 1e-4));
    }
  }
  angulos.sort((m, n) => m - n);
  return angulos.map((a) => {
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let t = R;
    for (const w of perto) {
      const h = cruzamentoDoRaio(px, py, dx, dy, w);
      if (h !== null && h < t) t = h;
    }
    return [px + dx * t, py + dy * t] as const;
  });
}

export const centroDoObjeto = (o: Objeto): Ponto =>
  o.k === 'c' ? [o.x, o.y] : [(o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2];

/** Raio do objeto (para blocos, meia diagonal). */
export const raioDoObjeto = (o: Objeto): number =>
  o.k === 'c' ? o.r : Math.hypot(o.x2 - o.x1, o.y2 - o.y1) / 2;

/** Contorno do objeto como segmentos: 4 lados no bloco, 16 no círculo. Todos marcados com `oid`. */
export function segmentosDoObjeto(o: Objeto): Segmento[] {
  const P: Ponto[] =
    o.k === 'r'
      ? [
          [o.x1, o.y1],
          [o.x2, o.y1],
          [o.x2, o.y2],
          [o.x1, o.y2],
        ]
      : Array.from(
          { length: 16 },
          (_, k) =>
            [
              o.x + o.r * Math.cos((k * Math.PI) / 8),
              o.y + o.r * Math.sin((k * Math.PI) / 8),
            ] as const,
        );
  return P.map((a, i) => ({ a, b: P[(i + 1) % P.length] as Ponto, oid: o.id }));
}

/** Há algum segmento entre (x1, y1) e (x2, y2)? Pontos a menos de 1 px nunca se bloqueiam. */
export function linhaBloqueada(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  segs: readonly Segmento[],
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const d = Math.hypot(dx, dy);
  if (d < 1) return false;
  for (const w of segs) {
    const h = cruzamentoDoRaio(x1, y1, dx / d, dy / d, w);
    if (h !== null && h < d - 0.5) return true;
  }
  return false;
}

/** O observador enxerga o objeto se ele está ao alcance e nada além dele mesmo está no caminho. */
export function objetoVisto(o: Objeto, de: XY, R: number, segs: readonly Segmento[]): boolean {
  const [cx, cy] = centroDoObjeto(o);
  if (Math.hypot(cx - de.x, cy - de.y) - raioDoObjeto(o) > R) return false;
  return !linhaBloqueada(
    de.x,
    de.y,
    cx,
    cy,
    segs.filter((w) => w.oid !== o.id),
  );
}

/** Distância do ponto ao segmento [a, b]. */
export function distanciaAoSegmento(p: XY, a: Ponto, b: Ponto): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / L)) : 0;
  return Math.hypot(p.x - (a[0] + t * dx), p.y - (a[1] + t * dy));
}

/** Ponto dentro do polígono (regra par-ímpar). Útil para conferir visibilidade sem raster. */
export function pontoNoPoligono(p: XY, poly: readonly Ponto[]): boolean {
  let dentro = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i] as Ponto;
    const [xj, yj] = poly[j] as Ponto;
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}
