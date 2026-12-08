/**
 * Transmissão ao vivo (fase 2, docs/arquitetura-cloud.md §2.1): o editor calcula o que os jogadores veem e
 * publica um frame filtrado na sala da campanha. Paredes, notas ocultas, textos de sala e criaturas
 * escondidas nunca saem daqui.
 *
 * O editor continua funcionando sem rede; a transmissão é opcional e reconecta sozinha.
 */
import {
  LIMIAR_NEVOA,
  celula,
  escondidaDosJogadores,
  escuridaoAtiva,
  infravisaoVe,
  raioDaCriatura,
} from '../../motor';
import type { RespostaEu } from '../../shared/api';
import {
  INTERVALO_FRAME_MS,
  LADO_MAX_MASCARA,
  PING,
  TIPOS_IMAGEM,
  type Frame,
  type MensagemDoMestre,
  type MensagemParaMestre,
  type TokenNoFrame,
} from '../../shared/protocolo';
import { $, botao, iniciais, lista, marcado } from './dom';
import {
  CAMADAS,
  CORES_JOGADORES,
  E,
  amostras,
  cena,
  raioJogador,
  recomporCobertura,
  recomporEscuridao,
} from './estado';
import { imagemDoMapaAtual } from './mapas';
import { COR_PIN, ICONE_PIN } from './pintura';

let campanhaId: string | null = null;
let ws: WebSocket | null = null;
let ativo = false;
let tentativas = 0;
let tempoReconectar = 0;
let tempoPing = 0;
let tempoFrame = 0;
let ultimoEnvio = 0;
/** Fotos que a sala já recebeu nesta conexão. */
let fotosEnviadas = new Set<string>();
/** Hash da imagem enviada ao R2, por blob (cada mapa é enviado uma vez). */
const imagensEnviadas = new WeakMap<Blob, string>();
const hashDeTexto = new Map<string, string>();

const status = (t: string): void => {
  $('aoVivoStatus').textContent = t;
};

async function sha256(dados: BufferSource): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', dados);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashDaFoto(data: string): Promise<string> {
  let h = hashDeTexto.get(data);
  if (!h) {
    h = await sha256(new TextEncoder().encode(data));
    hashDeTexto.set(data, h);
  }
  return h;
}

/* ---------- imagem do mapa ---------- */

/** PNG, JPEG e WebP vão como estão; outros formatos (GIF, AVIF…) são convertidos para PNG. */
async function imagemParaEnvio(blob: Blob): Promise<Blob> {
  if ((TIPOS_IMAGEM as readonly string[]).includes(blob.type)) return blob;
  const c = document.createElement('canvas');
  c.width = E.largura;
  c.height = E.altura;
  c.getContext('2d')!.drawImage(E.mapa!, 0, 0);
  return new Promise((ok, falha) =>
    c.toBlob(
      (b) => (b ? ok(b) : falha(new Error('Não consegui converter a imagem.'))),
      'image/png',
    ),
  );
}

async function enviarImagem(): Promise<string | null> {
  const original = imagemDoMapaAtual();
  if (!original || !campanhaId) return null;
  const pronta = imagensEnviadas.get(original);
  if (pronta) return pronta;
  const corpo = await imagemParaEnvio(original);
  const r = await fetch(`/api/campanhas/${campanhaId}/imagens`, {
    method: 'PUT',
    headers: { 'Content-Type': corpo.type },
    body: corpo,
  });
  if (!r.ok) {
    const { erro } = (await r.json().catch(() => ({}))) as { erro?: string };
    throw new Error(erro ?? `HTTP ${r.status}`);
  }
  const { hash } = (await r.json()) as { hash: string };
  imagensEnviadas.set(original, hash);
  return hash;
}

/* ---------- frame ---------- */

/** Reduz a camada para o envio (as camadas têm até 1800 px; a TV amplia com suavização). */
function mascara(fonte: HTMLCanvasElement): string {
  const k = Math.min(1, LADO_MAX_MASCARA / Math.max(fonte.width, fonte.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(fonte.width * k));
  c.height = Math.max(1, Math.round(fonte.height * k));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(fonte, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

/** Monta o frame e a lista de fotos que ele usa (hash → data URL). */
async function montarFrame(
  hashImagem: string,
): Promise<{ frame: Frame; fotos: Map<string, string> }> {
  const cn = cena();
  const escuro = escuridaoAtiva(cn);
  if (E.coberturaSuja) recomporCobertura();
  if (escuro && E.escuridaoSuja) recomporEscuridao();
  const fotos = new Map<string, string>();
  const comFoto = async (
    data: string | undefined,
    t: TokenNoFrame,
    nome: string,
  ): Promise<TokenNoFrame> => {
    if (data && data.startsWith('data:image/')) {
      const h = await hashDaFoto(data);
      fotos.set(h, data);
      t.foto = h;
    } else t.iniciais = iniciais(nome);
    return t;
  };

  const criaturas: TokenNoFrame[] = [];
  const criaturasPorCima: TokenNoFrame[] = [];
  for (const t of E.criaturas) {
    const porCima = !!t.show || infravisaoVe(cn, t, amostras);
    if (!porCima && escondidaDosJogadores(cn, t, amostras)) continue; // nunca sai do editor
    const npc = t.kind === 'npc';
    const token = await comFoto(
      t.data,
      {
        x: t.x,
        y: t.y,
        r: raioDaCriatura(cn, t),
        borda: npc ? '#8fa4f0' : '#e05a4e',
        fundo: npc ? '#4d5f9e' : '#9c3329',
      },
      t.name,
    );
    (porCima ? criaturasPorCima : criaturas).push(token);
  }

  const jogadores: TokenNoFrame[] = [];
  const rj = raioJogador();
  for (const [i, t] of E.jogadores.entries()) {
    if (!t) continue;
    jogadores.push(
      await comFoto(
        t.data,
        { x: t.x, y: t.y, r: rj, borda: CORES_JOGADORES[i]!, fundo: '#333' },
        `Jogador ${i + 1}`,
      ),
    );
  }

  // Pins revelados, só onde a névoa está aberta (posição de pin coberto não sai do editor).
  const pins = E.pins
    .filter((p) => p.kind !== 'room' && p.shown && amostras.cobertura(p.x, p.y) <= LIMIAR_NEVOA)
    .map((p) => ({
      x: p.x,
      y: p.y,
      r: Math.max(8, celula(cn) * 0.38),
      icone: ICONE_PIN[p.kind],
      cor: COR_PIN[p.kind],
    }));

  return {
    frame: {
      mapa: { hash: hashImagem, largura: E.largura, altura: E.altura },
      regiao: E.regiaoJogadores ? { ...E.regiaoJogadores } : null,
      cobertura: mascara(CAMADAS.cobertura.canvas),
      escuridao: escuro ? mascara(CAMADAS.escuridao.canvas) : null,
      criaturas,
      criaturasPorCima,
      pins,
      jogadores,
    },
    fotos,
  };
}

const enviar = (m: MensagemDoMestre): void => {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
};

let montando = false;
let pendente = false;

async function publicar(): Promise<void> {
  if (!ativo || !E.mapa || ws?.readyState !== WebSocket.OPEN || marcado('freeze')) return;
  if (montando) {
    pendente = true;
    return;
  }
  montando = true;
  try {
    const hash = await enviarImagem();
    if (!hash) return;
    const { frame, fotos } = await montarFrame(hash);
    const novas = Object.fromEntries([...fotos].filter(([h]) => !fotosEnviadas.has(h)));
    if (Object.keys(novas).length) {
      enviar({ tipo: 'fotos', fotos: novas });
      for (const h of Object.keys(novas)) fotosEnviadas.add(h);
    }
    enviar({ tipo: 'frame', frame });
    ultimoEnvio = performance.now();
  } catch (e) {
    status(`⚠ ${(e as Error).message}`);
  } finally {
    montando = false;
    if (pendente) {
      pendente = false;
      agendarFrame();
    }
  }
}

/** Algo mudou na cena: publica em breve (no máximo ~8 por segundo). */
export function agendarFrame(): void {
  if (!ativo) return;
  clearTimeout(tempoFrame);
  const espera = Math.max(0, INTERVALO_FRAME_MS - (performance.now() - ultimoEnvio));
  tempoFrame = window.setTimeout(() => void publicar(), espera);
}

/* ---------- conexão ---------- */

function conectar(): void {
  if (!campanhaId) return;
  const protocolo = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const s = new WebSocket(`${protocolo}//${location.host}/api/campanhas/${campanhaId}/ao-vivo`);
  ws = s;
  fotosEnviadas = new Set();
  status('conectando…');
  s.onopen = () => {
    tentativas = 0;
    status('📡 ao vivo');
    clearInterval(tempoPing);
    tempoPing = window.setInterval(() => s.readyState === WebSocket.OPEN && s.send(PING), 25_000);
    void publicar();
  };
  s.onmessage = (e) => {
    if (e.data === 'pong') return;
    const m = JSON.parse(String(e.data)) as MensagemParaMestre;
    if (m.tipo === 'presenca') {
      const partes = [`${m.jogadores} jogador(es)`, `${m.telas} tela(s)`];
      status(`📡 ao vivo · ${partes.join(', ')}`);
    }
  };
  s.onclose = (e) => {
    clearInterval(tempoPing);
    if (ws !== s) return;
    ws = null;
    if (!ativo) return;
    if (e.code === 4003) {
      parar('Você não faz mais parte desta campanha.');
      return;
    }
    // Rede caiu ou a sala reiniciou: tenta de novo, cada vez esperando mais (até 30 s).
    const espera = Math.min(30_000, 1000 * 2 ** tentativas++);
    status(`reconectando em ${Math.round(espera / 1000)} s…`);
    tempoReconectar = window.setTimeout(conectar, espera);
  };
}

function iniciar(): void {
  campanhaId = lista('aoVivoCampanha').value || null;
  if (!campanhaId) return;
  if (!E.mapa) {
    status('Abra um mapa antes de transmitir.');
    return;
  }
  ativo = true;
  botao('aoVivo').classList.add('on');
  botao('aoVivo').textContent = '⏹ Parar';
  lista('aoVivoCampanha').disabled = true;
  conectar();
}

function parar(motivo = ''): void {
  enviar({ tipo: 'pausa' });
  ativo = false;
  clearTimeout(tempoReconectar);
  clearTimeout(tempoFrame);
  clearInterval(tempoPing);
  const s = ws;
  ws = null;
  s?.close(1000, 'O mestre parou de transmitir.');
  botao('aoVivo').classList.remove('on');
  botao('aoVivo').textContent = '📡 Transmitir';
  lista('aoVivoCampanha').disabled = false;
  status(motivo);
}

/** Mostra os controles se houver login e alguma campanha em que o usuário seja dono ou mestre. */
export function ligarTransmissao(eu: RespostaEu): void {
  const minhas = eu.campanhas.filter((c) => c.papel !== 'jogador');
  if (!minhas.length) return;
  const sel = lista('aoVivoCampanha');
  sel.replaceChildren(
    ...minhas.map((c) => {
      const o = document.createElement('option');
      o.value = c.id;
      o.textContent = c.nome;
      return o;
    }),
  );
  $('aoVivoGrp').hidden = false;
  botao('aoVivo').onclick = () => (ativo ? parar() : iniciar());
  $('freeze').addEventListener('change', () => {
    if (!marcado('freeze')) agendarFrame();
  });
  addEventListener('pagehide', () => {
    if (ativo) enviar({ tipo: 'pausa' });
  });
}

/** Sugere transmitir para a campanha cujo espaço está aberto (se não estiver transmitindo). */
export function sugerirCampanha(id: string): void {
  const sel = lista('aoVivoCampanha');
  if (!ativo && [...sel.options].some((o) => o.value === id)) sel.value = id;
}
