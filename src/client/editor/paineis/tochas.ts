/** Tochas (de jogadores e de criaturas) e infravisão. Porte de `renderTorch`, `openTorch` e afins da v1. */
import { $, botao, entrada, esc, mostrar, visivel } from '../dom';
import { CORES_JOGADORES, E } from '../estado';
import { salvarEmBreve } from '../mapas';
import { redesenhar } from '../pintura';
import { bolinha, corDaCriatura } from './criaturas';

type Tipo = 'jogadores' | 'criaturas' | 'infra';
let tipo: Tipo = 'jogadores';

const soTochas = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('#torchPanel .torchOnly'),
];

export function renderizarTochasSeAberto(): void {
  if (visivel('torchPanel')) renderizarTochas();
}

function renderizarTochas(): void {
  const listaEl = $('torchList');
  if (tipo === 'infra') {
    $('torchTitle').textContent = 'Infravisão dos jogadores';
    for (const x of soTochas()) x.style.display = 'none';
    $('infraHelp').style.display = '';
    const linhas = E.jogadores.flatMap((t, i) => (t ? [{ t, i }] : []));
    listaEl.innerHTML = linhas.length
      ? linhas
          .map(
            ({ t, i }) =>
              `<label class="crit">${bolinha(CORES_JOGADORES[i]!, t.data, `Jogador ${i + 1}`)}<span class="nm">Jogador ${i + 1}</span>` +
              `<input type="number" data-infra="${i}" min="0" max="200" step="10" value="${t.infra || 0}" title="Alcance em ft (0 = sem infravisão)" style="width:64px"> ft</label>`,
          )
          .join('')
      : '<span class="mut">Nenhum token de jogador neste mapa.</span>';
    return;
  }
  for (const x of soTochas()) x.style.display = '';
  $('infraHelp').style.display = 'none';
  const jog = tipo === 'jogadores';
  $('torchTitle').textContent = jog ? 'Tochas dos jogadores' : 'Tochas de monstros e NPCs';
  const linhas = jog
    ? E.jogadores.flatMap((t, i) =>
        t
          ? [
              {
                i,
                acesa: !!t.torch,
                nome: `Jogador ${i + 1}`,
                data: t.data,
                cor: CORES_JOGADORES[i]!,
              },
            ]
          : [],
      )
    : E.criaturas.map((t, i) => ({
        i,
        acesa: !!t.torch,
        nome: t.name,
        data: t.data,
        cor: corDaCriatura(t),
      }));
  listaEl.innerHTML = linhas.length
    ? linhas
        .map(
          (r) =>
            `<label class="crit">${bolinha(r.cor, r.data, r.nome)}<span class="nm" title="${esc(r.nome)}">${esc(r.nome)}</span>` +
            `<input type="checkbox" data-i="${r.i}" ${r.acesa ? 'checked' : ''}> 🔥</label>`,
        )
        .join('')
    : `<span class="mut">${jog ? 'Nenhum token de jogador neste mapa.' : 'Nenhuma criatura neste mapa. Adicione em 👹 Criaturas.'}</span>`;
}

function abrir(t: Tipo): void {
  if (visivel('torchPanel') && tipo === t) {
    mostrar('torchPanel', false);
    return;
  }
  tipo = t;
  mostrar('torchPanel', true);
  renderizarTochas();
}

function acenderTodas(acesa: boolean): void {
  const alvos = tipo === 'jogadores' ? E.jogadores : E.criaturas;
  for (const t of alvos) if (t) t.torch = acesa;
  renderizarTochas();
  redesenhar();
  salvarEmBreve();
}

export function ligarTochas(): void {
  botao('torchPl').onclick = () => abrir('jogadores');
  botao('torchCr').onclick = () => abrir('criaturas');
  botao('infraBtn').onclick = () => abrir('infra');
  botao('torchClose').onclick = () => mostrar('torchPanel', false);
  $('torchList').onchange = (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset['infra'] !== undefined) {
      const t = E.jogadores[+el.dataset['infra']];
      if (t) {
        t.infra = Math.max(0, parseFloat(el.value) || 0);
        redesenhar();
        salvarEmBreve();
      }
      return;
    }
    if (el.type !== 'checkbox') return;
    const t = (tipo === 'jogadores' ? E.jogadores : E.criaturas)[+el.dataset['i']!];
    if (!t) return;
    t.torch = el.checked;
    renderizarTochas();
    redesenhar();
    salvarEmBreve();
  };
  botao('torchAll').onclick = () => acenderTodas(true);
  botao('torchNone').onclick = () => acenderTodas(false);
  const ft = entrada('torchFt');
  ft.onchange = () => {
    E.tochaFt = Math.max(5, parseFloat(ft.value) || 40);
    ft.value = String(E.tochaFt);
    redesenhar();
    salvarEmBreve();
  };
  entrada('torchMem').onchange = () => {
    redesenhar();
    salvarEmBreve();
  };
}
