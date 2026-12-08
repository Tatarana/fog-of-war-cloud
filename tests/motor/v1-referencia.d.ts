type Seg = { a: readonly [number, number]; b: readonly [number, number] };
export function rayHit(px: number, py: number, dx: number, dy: number, w: Seg): number | null;
export function visPoly(px: number, py: number, R: number, segs: Seg[]): [number, number][];
export function objSegsOf(o: object): Seg[];
export function blockedLine(x1: number, y1: number, x2: number, y2: number, segs: Seg[]): boolean;
export function detectFromLum(
  lum: ArrayLike<number>,
  w: number,
  h: number,
  thr: number,
  minLen: number,
  invert: boolean,
): Seg[];
export function otsu(lum: ArrayLike<number>): number;
