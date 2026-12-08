/** Tokens de monstros e NPCs: escondidos dos jogadores até a névoa abrir. Porte de `renderCrit` e afins da v1. */
import {
  $,
  avisar,
  botao,
  entrada,
  esc,
  fotoDeToken,
  iniciais,
  lista,
  novoId,
  srcSeguro,
  visivel,
  mostrar,
} from '../dom';
import { E, celulaAtual, type CriaturaViva } from '../estado';
import { salvarEmBreve } from '../mapas';
import { centralizarEm, centroDaTela, redesenhar } from '../pintura';
import { paraMapa } from '../../../motor';
import { renderizarTochasSeAberto } from './tochas';

const TAMANHOS = [0.5, 1, 1.5, 2, 3, 4, 5, 6];
const tamanhos = (v: number): number[] =>
  TAMANHOS.includes(v) ? TAMANHOS : [...TAMANHOS, v].sort((a, b) => a - b);

export const corDaCriatura = (t: { kind: string }): string =>
  t.kind === 'npc' ? '#4d5f9e' : '#9c3329';

/** Bolinha com a foto ou as iniciais (lista de criaturas e de tochas). */
export const bolinha = (cor: string, data: string | undefined, nome: string): string =>
  `<span class="dot" style="background:${cor}">${
    data && srcSeguro(data) ? `<img alt="" src="${srcSeguro(data)}">` : esc(iniciais(nome))
  }</span>`;

let foto: { data: string; img: HTMLCanvasElement } | null = null;

export function renderizarCriaturas(): void {
  $('critList').innerHTML = E.criaturas.length
    ? E.criaturas
        .map((t, i) => {
          const esc1 = t.scale || 1;
          return `<div class="crit">${bolinha(corDaCriatura(t), t.data, t.name)}
    <span class="nm" title="${esc(t.name)}">${esc(t.name)}</span>
    <select data-a="size" data-i="${i}" title="Tamanho em quadrados do grid">${tamanhos(esc1)
      .map(
        (v) =>
          `<option value="${v}"${esc1 === v ? ' selected' : ''}>${v === 0.5 ? '½' : v}</option>`,
      )
      .join('')}</select>
    <button data-a="loc" data-i="${i}" title="Localizar no mapa">🎯</button>
    <button data-a="cold" data-i="${i}" title="${
      t.cold
        ? 'Sangue frio (ex.: morto-vivo): a infravisão NÃO enxerga. Clique para mudar'
        : 'Sangue quente: a infravisão enxerga no escuro. Clique para marcar como sangue frio'
    }" style="${t.cold ? 'background:#2d4a63' : ''}">❄</button>
    <button data-a="show" data-i="${i}" title="${
      t.show
        ? 'Sempre visível para os jogadores. Clique para voltar ao automático'
        : 'Automático: aparece quando a névoa abrir. Clique para mostrar já'
    }">${t.show ? '👁' : '🙈'}</button>
    <button data-a="del" data-i="${i}" title="Remover">🗑</button></div>`;
        })
        .join('')
    : '<span class="mut">Nenhuma criatura neste mapa.</span>';
  renderizarTochasSeAberto();
}

function adicionar(): void {
  if (!E.mapa) {
    avisar('Carregue um mapa antes de adicionar criaturas.');
    return;
  }
  const kind = lista('critKind').value === 'npc' ? 'npc' : 'monster';
  const n = Math.max(1, Math.min(20, parseInt(entrada('critQty').value) || 1));
  const base = entrada('critName').value.trim() || (kind === 'npc' ? 'NPC' : 'Monstro');
  const c0 = paraMapa(E.vista, centroDaTela());
  const escala = parseFloat(lista('critSize').value) || 1;
  const passo = celulaAtual() * Math.max(escala, 1) * 1.2;
  for (let i = 0; i < n; i++) {
    const nova: CriaturaViva = {
      id: novoId(),
      name: n > 1 ? `${base} ${i + 1}` : base,
      kind,
      data: foto?.data ?? '',
      img: foto?.img ?? null,
      scale: escala,
      x: Math.max(0, Math.min(E.largura, c0.x + (i - (n - 1) / 2) * passo)),
      y: Math.max(0, Math.min(E.altura, c0.y + celulaAtual() * 1.5)),
      show: false,
    };
    E.criaturas.push(nova);
  }
  foto = null;
  $('critPhotoName').textContent = '';
  entrada('critName').value = '';
  renderizarCriaturas();
  redesenhar();
  salvarEmBreve();
}

export function ligarCriaturas(): void {
  botao('critBtn').onclick = () => {
    const abrir = !visivel('critPanel');
    mostrar('critPanel', abrir);
    if (abrir) renderizarCriaturas();
  };
  const arquivo = entrada('critPhoto');
  arquivo.onchange = async () => {
    const f = arquivo.files?.[0];
    arquivo.value = '';
    foto = null;
    $('critPhotoName').textContent = '';
    if (!f) return;
    try {
      foto = await fotoDeToken(f);
      $('critPhotoName').textContent = f.name.slice(0, 18);
    } catch {
      alert('Não consegui abrir essa foto.');
    }
  };
  botao('critAdd').onclick = adicionar;
  $('critList').onchange = (e) => {
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-a=size]');
    const t = sel ? E.criaturas[+sel.dataset['i']!] : undefined;
    if (!sel || !t) return;
    t.scale = parseFloat(sel.value) || 1;
    redesenhar();
    salvarEmBreve();
  };
  botao('critReset').onclick = () => {
    for (const t of E.criaturas) t.scale = 1;
    renderizarCriaturas();
    redesenhar();
    salvarEmBreve();
  };
  $('critList').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-a]');
    if (!b) return;
    const i = +b.dataset['i']!;
    const t = E.criaturas[i];
    if (!t) return;
    const acao = b.dataset['a'];
    if (acao === 'del') E.criaturas.splice(i, 1);
    else if (acao === 'show') t.show = !t.show;
    else if (acao === 'cold') t.cold = !t.cold;
    else centralizarEm(t);
    renderizarCriaturas();
    redesenhar();
    salvarEmBreve();
  };
}
