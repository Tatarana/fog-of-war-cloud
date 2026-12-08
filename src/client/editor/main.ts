/**
 * Editor do mestre (fase 1): o editor da v1 como PWA, salvando no navegador (IndexedDB).
 * Ver docs/arquitetura-cloud.md §6.
 */
import { pedirArmazenamentoPersistente } from './armazenamento';
import { $, botao, entrada } from './dom';
import { atualizarDesfazer, desfazerUltimo } from './desfazer';
import { E, type Ferramenta } from './estado';
import {
  abrirJanelaJogadores,
  enquadrar,
  fecharJanelaJogadores,
  mapaInteiroParaJogadores,
  renderizarJogadores,
} from './janela-jogadores';
import { ligarMapas, restaurarSessao } from './mapas';
import { ligarCriaturas } from './paineis/criaturas';
import { ligarDeteccao } from './paineis/deteccao';
import { ligarJogadores } from './paineis/jogadores';
import { ligarLuzes } from './paineis/luzes';
import { ligarNotas } from './paineis/notas';
import { ligarTochas } from './paineis/tochas';
import { ligarPonteiro, preencherTudo } from './ponteiro';
import { ajustarVista, centroDaTela, renderizar, zoomEm } from './pintura';
import { registrarServiceWorker } from './pwa';
import type { RespostaEu } from '../../shared/api';
import { ligarEspacos, prepararEspaco } from './espacos';
import { ligarTransmissao } from './transmissao';

function ligarBarra(): void {
  const ferramentas = $('tools');
  ferramentas.onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-t]');
    if (!b) return;
    E.ferramenta = b.dataset['t'] as Ferramenta;
    for (const x of ferramentas.children) x.classList.toggle('on', x === b);
    $('dm').style.cursor = E.ferramenta === 'pan' ? 'grab' : 'crosshair';
    renderizar();
  };
  const modos = $('modes');
  modos.onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-m]');
    if (!b) return;
    E.revelar = b.dataset['m'] === 'reveal';
    for (const x of modos.children) x.classList.toggle('on', x === b);
    renderizar();
  };
  entrada('size').oninput = renderizar;
  botao('undo').onclick = desfazerUltimo;
  botao('revAll').onclick = () => preencherTudo(true);
  botao('hideAll').onclick = () => {
    if (E.mapa && confirm('Cobrir o mapa inteiro com névoa?')) preencherTudo(false);
  };
  botao('zin').onclick = () => zoomEm(centroDaTela(), 1.3);
  botao('zout').onclick = () => zoomEm(centroDaTela(), 1 / 1.3);
  botao('fit').onclick = ajustarVista;
  entrada('asPlayers').onchange = renderizar;
  entrada('showGrid').onchange = renderizar;
  entrada('freeze').onchange = renderizarJogadores;
  botao('open').onclick = abrirJanelaJogadores;
  botao('frame').onclick = () => enquadrar($('stage').clientWidth, $('stage').clientHeight);
  botao('whole').onclick = mapaInteiroParaJogadores;
  addEventListener('beforeunload', fecharJanelaJogadores);
}

ligarBarra();
ligarPonteiro();
ligarMapas();
ligarJogadores();
ligarCriaturas();
ligarTochas();
ligarLuzes();
ligarNotas();
ligarDeteccao();
atualizarDesfazer();
pedirArmazenamentoPersistente();
registrarServiceWorker();

/** Login e campanhas (sem login ou sem rede, o editor segue local ou no cache da campanha). */
async function quemSou(): Promise<RespostaEu | null> {
  try {
    const r = await fetch('/api/eu', { credentials: 'same-origin' });
    return r.ok ? ((await r.json()) as RespostaEu) : null;
  } catch {
    return null;
  }
}

async function iniciar(): Promise<void> {
  const espaco = prepararEspaco();
  await restaurarSessao();
  const eu = await quemSou();
  if (eu) ligarTransmissao(eu);
  await ligarEspacos(eu, espaco);
}

void iniciar();
