/**
 * Desenho de um frame ao vivo (jogador no tablet e, depois, as TVs pareadas). Mesma ordem de camadas da
 * tela dos jogadores da v1: mapa, criaturas e pins sob a névoa, cobertura, escuridão, criaturas por cima e
 * jogadores.
 */
import type { Frame, TokenNoFrame } from '../../shared/protocolo';

export type Imagem = HTMLImageElement | ImageBitmap;

/** Zoom e deslocamento: tela = mapa × s + (x, y). */
export interface Vista {
  s: number;
  x: number;
  y: number;
}

/** Tudo o que já foi decodificado para desenhar o frame. */
export interface Recursos {
  mapa: Imagem | null;
  cobertura: Imagem | null;
  escuridao: Imagem | null;
  fotos: Map<string, Imagem>;
}

const VOLTA = 2 * Math.PI;

/** Vista que enquadra a região do mestre (ou o mapa inteiro) numa tela `w` × `h`. */
export function vistaDoFrame(f: Frame, w: number, h: number): Vista {
  const r = f.regiao ?? { x: 0, y: 0, w: f.mapa.largura, h: f.mapa.altura };
  const s = Math.min(w / r.w, h / r.h);
  return { s, x: (w - r.w * s) / 2 - r.x * s, y: (h - r.h * s) / 2 - r.y * s };
}

function token(ctx: CanvasRenderingContext2D, t: TokenNoFrame, fotos: Map<string, Imagem>): void {
  const foto = t.foto ? fotos.get(t.foto) : undefined;
  ctx.save();
  ctx.beginPath();
  ctx.arc(t.x, t.y, t.r, 0, VOLTA);
  ctx.clip();
  if (foto) {
    const q = Math.min(foto.width, foto.height);
    ctx.drawImage(
      foto,
      (foto.width - q) / 2,
      (foto.height - q) / 2,
      q,
      q,
      t.x - t.r,
      t.y - t.r,
      2 * t.r,
      2 * t.r,
    );
  } else {
    ctx.fillStyle = t.fundo;
    ctx.fillRect(t.x - t.r, t.y - t.r, 2 * t.r, 2 * t.r);
    if (t.iniciais) {
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.round(t.r * 0.95)}px Georgia`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.iniciais, t.x, t.y);
    }
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(t.x, t.y, t.r, 0, VOLTA);
  ctx.lineWidth = Math.max(2, t.r * 0.12);
  ctx.strokeStyle = t.borda;
  ctx.stroke();
}

/** Desenha o frame no canvas (já dimensionado em px físicos; `dpr` = px físicos por px CSS). */
export function desenharFrame(
  c: HTMLCanvasElement,
  f: Frame,
  rec: Recursos,
  v: Vista,
  dpr: number,
): void {
  const ctx = c.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  if (!rec.mapa || !rec.cobertura) return; // sem cobertura nunca desenha o mapa descoberto
  const { largura: W, altura: H } = f.mapa;
  ctx.setTransform(dpr * v.s, 0, 0, dpr * v.s, dpr * v.x, dpr * v.y);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(rec.mapa, 0, 0, W, H);
  for (const t of f.criaturas) token(ctx, t, rec.fotos);
  for (const p of f.pins) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, VOLTA);
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = '#2a1f12';
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = Math.max(2, p.r * 0.16);
    ctx.strokeStyle = p.cor;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.round(p.r * 1.15)}px serif`;
    ctx.fillText(p.icone, p.x, p.y + p.r * 0.05);
    ctx.restore();
  }
  ctx.drawImage(rec.cobertura, 0, 0, W, H);
  if (f.escuridao && rec.escuridao) ctx.drawImage(rec.escuridao, 0, 0, W, H);
  for (const t of f.criaturasPorCima) token(ctx, t, rec.fotos);
  for (const t of f.jogadores) token(ctx, t, rec.fotos);
}

export const decodificar = (src: string): Promise<HTMLImageElement> =>
  new Promise((ok, falha) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => falha(new Error('imagem inválida'));
    i.src = src;
  });
