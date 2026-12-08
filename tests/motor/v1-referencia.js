// Cópia LITERAL das funções de geometria da v1 (Tatarana/fog-of-war, nevoa-de-guerra.html, versão "V1"),
// usada só como referência nos testes de fidelidade do porte. Não editar: se a v1 mudar, atualize a cópia.
// prettier-ignore
export function rayHit(px, py, dx, dy, w){
  const x1 = w.a[0], y1 = w.a[1], ex = w.b[0]-x1, ey = w.b[1]-y1, den = dx*ey - dy*ex;
  if(Math.abs(den) < 1e-9) return null;
  const t = ((x1-px)*ey - (y1-py)*ex) / den, u = ((x1-px)*dy - (y1-py)*dx) / den;
  return (t >= 0 && u >= 0 && u <= 1) ? t : null;
};
// prettier-ignore
export function visPoly(px, py, R, segs){
  const near = segs.filter(w => Math.max(w.a[0], w.b[0]) >= px-R && Math.min(w.a[0], w.b[0]) <= px+R && Math.max(w.a[1], w.b[1]) >= py-R && Math.min(w.a[1], w.b[1]) <= py+R);
  const TAU = 2*Math.PI, nm = a => ((a % TAU) + TAU) % TAU;
  const ang = []; for(let k = 0; k < 64; k++) ang.push(k*Math.PI/32);
  near.forEach(w => [w.a, w.b].forEach(q => { const a = Math.atan2(q[1]-py, q[0]-px); ang.push(nm(a-1e-4), nm(a), nm(a+1e-4)); }));
  ang.sort((m, n)=>m-n);
  return ang.map(a => {
    const dx = Math.cos(a), dy = Math.sin(a); let t = R;
    for(const w of near){ const h = rayHit(px, py, dx, dy, w); if(h !== null && h < t) t = h; }
    return [px + dx*t, py + dy*t];
  });
};
// prettier-ignore
export function objSegsOf(o){
  if(o.k === 'r'){ const P = [[o.x1, o.y1], [o.x2, o.y1], [o.x2, o.y2], [o.x1, o.y2]]; return P.map((q, i) => ({ a:q, b:P[(i+1) % 4] })); }
  const P = Array.from({ length:16 }, (_, k) => [o.x + o.r*Math.cos(k*Math.PI/8), o.y + o.r*Math.sin(k*Math.PI/8)]);
  return P.map((q, i) => ({ a:q, b:P[(i+1) % 16] }));
};
// prettier-ignore
export function blockedLine(x1, y1, x2, y2, segs){
  const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy); if(d < 1) return false;
  for(const w of segs){ const h = rayHit(x1, y1, dx/d, dy/d, w); if(h !== null && h < d - .5) return true; }
  return false;
};
