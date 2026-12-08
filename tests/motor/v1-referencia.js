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
// prettier-ignore
export function detectFromLum(lum, w, h, thr, minLen, invert){
  const B = new Uint8Array(w*h), E = new Uint8Array(w*h);
  for(let i = 0; i < w*h; i++) B[i] = (invert ? lum[i] > thr : lum[i] < thr) ? 1 : 0;
  for(let y = 1; y < h-1; y++) for(let x = 1; x < w-1; x++){ const i = y*w + x; if(B[i] && (!B[i-1] || !B[i+1] || !B[i-w] || !B[i+w])) E[i] = 1; }
  const GAP = 2, TOL = 4, MAXT = 10;
  const runs = horiz => {
    const out = [], n1 = horiz ? h : w, n2 = horiz ? w : h;
    for(let p = 0; p < n1; p++){
      let st = -1, last = -9;
      for(let q = 0; q < n2; q++){
        if(E[horiz ? p*w + q : q*w + p]){ if(st < 0) st = q; last = q; }
        else if(st >= 0 && q - last > GAP){ if(last - st + 1 >= minLen) out.push({ p, s:st, e:last }); st = -1; }
      }
      if(st >= 0 && last - st + 1 >= minLen) out.push({ p, s:st, e:last });
    }
    return out;
  };
  const group = rs => { // junta as bordas dos dois lados de um traço (e traços grossos) numa só parede
    rs.sort((a, b) => a.p - b.p || a.s - b.s);
    const G = [];
    for(const r of rs){
      let g = null;
      for(let i = G.length-1, n = 0; i >= 0 && n < 60; i--, n++){
        const o = G[i], ov = Math.min(r.e, o.e) - Math.max(r.s, o.s);
        if(r.p - o.pEnd <= TOL && r.p - o.p0 <= MAXT && ov >= 0.5*Math.min(r.e - r.s, o.e - o.s)){ g = o; break; }
      }
      const len = r.e - r.s + 1;
      if(g){ g.pEnd = r.p; g.sum += r.p*len; g.w += len; g.s = Math.min(g.s, r.s); g.e = Math.max(g.e, r.e); }
      else G.push({ p0:r.p, pEnd:r.p, sum:r.p*len, w:len, s:r.s, e:r.e });
    }
    return G.map(g => ({ p:g.sum/g.w, s:g.s, e:g.e }));
  };
  const segs = [];
  group(runs(true)).forEach(g => segs.push({ a:[g.s - TOL, g.p], b:[g.e + TOL, g.p] }));
  group(runs(false)).forEach(g => segs.push({ a:[g.p, g.s - TOL], b:[g.p, g.e + TOL] }));
  return segs;
};
// prettier-ignore
export function otsu(lum){
  const hist = new Array(256).fill(0); for(let i = 0; i < lum.length; i++) hist[lum[i]]++;
  let sum = 0, tot = lum.length; for(let t = 0; t < 256; t++) sum += t*hist[t];
  let sumB = 0, wB = 0, best = 0, thr = 110;
  for(let t = 0; t < 256; t++){ wB += hist[t]; if(!wB) continue; const wF = tot - wB; if(!wF) break; sumB += t*hist[t]; const d = sumB/wB - (sum - sumB)/wF, v = wB*wF*d*d; if(v > best){ best = v; thr = t; } }
  return thr;
};
