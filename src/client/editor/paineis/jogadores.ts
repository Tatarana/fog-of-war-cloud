/** Tokens dos jogadores (os 5 espaços com foto) e o círculo do grupo. Porte de `slotsUI` e afins da v1. */
import { paraMapa } from '../../../motor';
import { $, avisar, botao, entrada, fotoDeToken, srcSeguro } from '../dom';
import { CORES_JOGADORES, E, celulaAtual, raioJogador } from '../estado';
import { salvarEmBreve, salvarMeta } from '../mapas';
import { centralizarEm, centroDaTela, redesenhar, renderizar } from '../pintura';
import { renderizarTochasSeAberto } from './tochas';

const espacos = (): HTMLButtonElement[] => [
  ...$('slots').querySelectorAll<HTMLButtonElement>('.slot'),
];

export function renderizarSlots(): void {
  espacos().forEach((b, i) => {
    const t = E.jogadores[i];
    b.innerHTML = t && srcSeguro(t.data) ? `<img alt="" src="${srcSeguro(t.data)}">` : '+';
    b.style.borderColor = CORES_JOGADORES[i]!;
  });
  renderizarTochasSeAberto();
}

export function sincronizarGrupo(): void {
  botao('grpBtn').classList.toggle('on', E.grupo.on);
  entrada('grpR').value = String(E.grupo.rs);
}

let espacoEscolhido = -1;

export function ligarJogadores(): void {
  $('slots').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.slot');
    if (!b) return;
    const i = +b.dataset['i']!;
    if (!E.mapa) {
      avisar('Carregue um mapa antes de colocar tokens.');
      return;
    }
    const t = E.jogadores[i];
    if (t) centralizarEm(t);
    else {
      espacoEscolhido = i;
      entrada('tokFile').click();
    }
  });
  $('slots').addEventListener('dblclick', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.slot');
    if (!b) return;
    const i = +b.dataset['i']!;
    if (E.jogadores[i] && confirm(`Remover o token ${i + 1}?`)) {
      E.jogadores[i] = null;
      renderizarSlots();
      redesenhar();
      salvarEmBreve();
      void salvarMeta();
    }
  });
  const arquivo = entrada('tokFile');
  arquivo.onchange = async () => {
    const f = arquivo.files?.[0];
    arquivo.value = '';
    if (!f || !E.mapa || espacoEscolhido < 0) return;
    try {
      const { img, data } = await fotoDeToken(f);
      const m = paraMapa(E.vista, centroDaTela());
      E.jogadores[espacoEscolhido] = {
        img,
        data,
        x: Math.max(0, Math.min(E.largura, m.x + (espacoEscolhido - 2) * raioJogador() * 2.4)),
        y: Math.max(0, Math.min(E.altura, m.y)),
      };
      renderizarSlots();
      redesenhar();
      salvarEmBreve();
    } catch {
      alert('Não consegui abrir essa foto.');
    }
  };

  botao('grpBtn').onclick = () => {
    if (!E.mapa) {
      avisar('Carregue um mapa primeiro.');
      return;
    }
    const g = E.grupo;
    g.on = !g.on;
    if (g.on) {
      // Posiciona o círculo em volta dos jogadores, já do tamanho que os comporta.
      const pl = E.jogadores.filter((t) => !!t);
      if (pl.length) {
        g.x = pl.reduce((a, t) => a + t.x, 0) / pl.length;
        g.y = pl.reduce((a, t) => a + t.y, 0) / pl.length;
        const longe = Math.max(...pl.map((t) => Math.hypot(t.x - g.x, t.y - g.y))) + raioJogador();
        g.rs = Math.max(1.5, Math.min(12, Math.ceil((longe / celulaAtual()) * 1.15 * 2) / 2));
      } else {
        Object.assign(g, paraMapa(E.vista, centroDaTela()));
        g.rs = 3;
      }
      avisar(
        'Arraste o círculo para levar juntos todos os tokens dentro dele. Desligue-o para pintar a névoa nessa área.',
      );
    }
    sincronizarGrupo();
    redesenhar();
    salvarEmBreve();
  };
  entrada('grpR').oninput = () => {
    E.grupo.rs = +entrada('grpR').value;
    renderizar();
    salvarEmBreve();
  };
  entrada('gridPx').onchange = () => {
    const v = parseFloat(entrada('gridPx').value);
    E.gridPx = v > 0 ? v : 0;
    redesenhar();
    salvarEmBreve();
  };
  for (const id of ['revealMove', 'vision', 'tokSize', 'showWalls'])
    entrada(id).addEventListener(id === 'vision' || id === 'tokSize' ? 'input' : 'change', () => {
      redesenhar();
      if (id === 'tokSize') salvarEmBreve();
    });
}
