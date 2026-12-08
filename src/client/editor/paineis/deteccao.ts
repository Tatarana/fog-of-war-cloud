/** Painel "Detectar paredes" (experimental). Porte de `prepareDetect`, `runDetect` e do painel da v1. */
import {
  LADO_MAX_DETECCAO,
  MAX_TRECHOS,
  detectarParedes,
  limiarOtsu,
  luminancia,
} from '../../../motor';
import { $, avisar, botao, entrada, marcado, mostrar, numero } from '../dom';
import { E, I } from '../estado';
import { guardarVetor } from '../desfazer';
import { salvarEmBreve } from '../mapas';
import { redesenhar, renderizar } from '../pintura';

let imagem: { w: number; h: number; k: number; lum: Uint8Array } | null = null;
let tempo = 0;

function preparar(): NonNullable<typeof imagem> {
  if (imagem) return imagem;
  const k = Math.min(1, LADO_MAX_DETECCAO / Math.max(E.largura, E.altura));
  const w = Math.max(1, Math.round(E.largura * k));
  const h = Math.max(1, Math.round(E.altura * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(E.mapa!, 0, 0, w, h);
  imagem = { w, h, k, lum: luminancia(ctx.getImageData(0, 0, w, h).data, w * h) };
  return imagem;
}

function detectar(): void {
  const { w, h, k, lum } = preparar();
  const segs = detectarParedes(lum, w, h, numero('detThr'), numero('detLen'), marcado('detInv'));
  const info = $('detInfo');
  if (segs.length > MAX_TRECHOS) {
    I.sugeridas = null;
    info.textContent = `Traços demais (${segs.length}). Aumente o comprimento mínimo ou ajuste o limiar.`;
    botao('detApply').disabled = true;
    renderizar();
    return;
  }
  I.sugeridas = segs.map((g) => ({ a: [g.a[0] / k, g.a[1] / k], b: [g.b[0] / k, g.b[1] / k] }));
  info.textContent = segs.length
    ? `${segs.length} trechos detectados (em rosa). Ajuste e depois aplique.`
    : 'Nenhum trecho encontrado. Tente outro limiar.';
  botao('detApply').disabled = !segs.length;
  renderizar();
}

const detectarEmBreve = (): void => {
  clearTimeout(tempo);
  tempo = window.setTimeout(detectar, 200);
};

/** Fecha o painel. `esquecerImagem`: o mapa mudou, a luminância precisa ser recalculada. */
export function fecharDeteccao(esquecerImagem = false): void {
  I.sugeridas = null;
  if (esquecerImagem) imagem = null;
  mostrar('detPanel', false);
  renderizar();
}

export function ligarDeteccao(): void {
  botao('detect').onclick = () => {
    if (!E.mapa) {
      avisar('Carregue um mapa primeiro.');
      return;
    }
    entrada('detThr').value = String(Math.max(60, Math.min(180, limiarOtsu(preparar().lum))));
    mostrar('detPanel', true);
    detectar();
  };
  entrada('detThr').oninput = detectarEmBreve;
  entrada('detLen').oninput = detectarEmBreve;
  entrada('detInv').onchange = detectarEmBreve;
  botao('detCancel').onclick = () => fecharDeteccao();
  botao('detApply').onclick = () => {
    const segs = I.sugeridas;
    if (!segs?.length) return;
    guardarVetor();
    for (const g of segs) E.paredes.push({ a: g.a, b: g.b, door: false, open: false });
    avisar(
      `${segs.length} paredes adicionadas. Use 🧽 Apagar para corrigir e 🚪 Porta para marcar as portas.`,
    );
    fecharDeteccao();
    redesenhar();
    salvarEmBreve();
  };
}
