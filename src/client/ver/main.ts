/**
 * Visão ao vivo de quem assiste (perfil jogador, docs/arquitetura-cloud.md §2.3): o mesmo frame das TVs,
 * só leitura, com zoom e arrasto locais. Endereço: /ver.html?campanha=<id>.
 */
import type { RespostaEu } from '../../shared/api';
import { PING, type Frame, type MensagemParaTela } from '../../shared/protocolo';
import {
  decodificar,
  desenharFrame,
  vistaDoFrame,
  type Imagem,
  type Recursos,
  type Vista,
} from './desenho';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('c');
const campanha = new URLSearchParams(location.search).get('campanha');

let frame: Frame | null = null;
const rec: Recursos = { mapa: null, cobertura: null, escuridao: null, fotos: new Map() };
let hashDoMapa: string | null = null;
/** Zoom/arrasto local; `null` = enquadramento do mestre. */
let local: Vista | null = null;
let sequencia = 0;
let tentativas = 0;
let tempoPing = 0;

function esperar(html: string | null): void {
  const e = $('espera');
  e.hidden = html === null;
  if (html !== null) $('esperaTexto').innerHTML = html; // só textos fixos desta página
}

/* ---------- desenho ---------- */

let quadro = 0;
function desenhar(): void {
  if (quadro) return;
  quadro = requestAnimationFrame(() => {
    quadro = 0;
    const dpr = window.devicePixelRatio || 1;
    const w = innerWidth;
    const h = innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    if (!frame) {
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    desenharFrame(canvas, frame, rec, local ?? vistaDoFrame(frame, w, h), dpr);
  });
}
addEventListener('resize', desenhar);

async function receberFrame(f: Frame): Promise<void> {
  const minha = ++sequencia;
  try {
    let mapa = rec.mapa;
    if (f.mapa.hash !== hashDoMapa) {
      const r = await fetch(
        `/api/campanhas/${encodeURIComponent(campanha!)}/imagens/${f.mapa.hash}`,
      );
      if (!r.ok) throw new Error(`imagem: HTTP ${r.status}`);
      mapa = await createImageBitmap(await r.blob());
    }
    const [cobertura, escuridao] = await Promise.all([
      decodificar(f.cobertura),
      f.escuridao ? decodificar(f.escuridao) : Promise.resolve(null),
    ]);
    if (minha !== sequencia) return; // chegou um frame mais novo enquanto este carregava
    if (f.mapa.hash !== hashDoMapa) {
      if (rec.mapa && 'close' in rec.mapa) rec.mapa.close();
      hashDoMapa = f.mapa.hash;
      local = null; // mapa novo: volta ao enquadramento do mestre
    }
    Object.assign(rec, { mapa, cobertura, escuridao });
    frame = f;
    esperar(null);
    desenhar();
  } catch (e) {
    console.warn('Frame descartado:', e);
  }
}

async function receberFotos(fotos: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(fotos).map(async ([h, data]) => {
      try {
        rec.fotos.set(h, (await decodificar(data)) as Imagem);
      } catch {
        /* foto inválida: o token fica sem foto */
      }
    }),
  );
  desenhar();
}

/* ---------- conexão ---------- */

function conectar(): void {
  const protocolo = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(
    `${protocolo}//${location.host}/api/campanhas/${encodeURIComponent(campanha!)}/ao-vivo?como=jogador`,
  );
  ws.onopen = () => {
    tentativas = 0;
    if (!frame) esperar('Aguardando o mestre começar a transmitir…');
    clearInterval(tempoPing);
    tempoPing = window.setInterval(() => ws.readyState === WebSocket.OPEN && ws.send(PING), 25_000);
  };
  ws.onmessage = (e) => {
    if (e.data === 'pong') return;
    const m = JSON.parse(String(e.data)) as MensagemParaTela;
    if (m.tipo === 'frame') void receberFrame(m.frame);
    else if (m.tipo === 'fotos') void receberFotos(m.fotos);
    else if (m.tipo === 'pausa') {
      frame = null;
      desenhar();
      esperar('O mestre pausou a transmissão.');
    }
  };
  ws.onclose = (e) => {
    clearInterval(tempoPing);
    if (e.code === 4003) {
      frame = null;
      desenhar();
      esperar('Você não faz mais parte desta campanha.');
      return;
    }
    const espera = Math.min(30_000, 1000 * 2 ** tentativas++);
    esperar(frame ? null : 'Sem conexão. Tentando de novo…');
    setTimeout(conectar, espera);
  };
}

/* ---------- zoom e arrasto locais ---------- */

const atual = (): Vista =>
  local ?? (frame ? vistaDoFrame(frame, innerWidth, innerHeight) : { s: 1, x: 0, y: 0 });

function zoom(px: number, py: number, f: number): void {
  if (!frame) return;
  const v = atual();
  const s = Math.max(0.05, Math.min(40, v.s * f));
  local = { s, x: px - ((px - v.x) * s) / v.s, y: py - ((py - v.y) * s) / v.s };
  desenhar();
}

function ligarControles(): void {
  const ponteiros = new Map<number, { x: number; y: number }>();
  let pinca: number | null = null;
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom(e.clientX, e.clientY, e.deltaY < 0 ? 1.15 : 1 / 1.15);
    },
    { passive: false },
  );
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ponteiros.size === 2) {
      const [a, b] = [...ponteiros.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      pinca = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const antes = ponteiros.get(e.pointerId);
    if (!antes || !frame) return;
    const agora = { x: e.clientX, y: e.clientY };
    ponteiros.set(e.pointerId, agora);
    if (ponteiros.size >= 2 && pinca) {
      const [a, b] = [...ponteiros.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoom((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinca);
      pinca = d;
    } else {
      const v = atual();
      local = { s: v.s, x: v.x + agora.x - antes.x, y: v.y + agora.y - antes.y };
      desenhar();
    }
  });
  const soltar = (e: PointerEvent): void => {
    ponteiros.delete(e.pointerId);
    if (ponteiros.size < 2) pinca = null;
  };
  canvas.addEventListener('pointerup', soltar);
  canvas.addEventListener('pointercancel', soltar);
  $('zi').onclick = () => zoom(innerWidth / 2, innerHeight / 2, 1.25);
  $('zo').onclick = () => zoom(innerWidth / 2, innerHeight / 2, 1 / 1.25);
  $('zr').onclick = () => {
    local = null;
    desenhar();
  };
  const telaCheia = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  };
  $('tela').onclick = telaCheia;
  canvas.addEventListener('dblclick', telaCheia);
}

/** Mantém a tela acesa (tablet/TV), onde o navegador permitir. */
async function manterAcesa(): Promise<void> {
  try {
    await navigator.wakeLock?.request('screen');
  } catch {
    /* sem suporte ou sem permissão */
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void manterAcesa();
});

/* ---------- início ---------- */

async function iniciar(): Promise<void> {
  const r = await fetch('/api/eu').catch(() => null);
  if (!r || r.status === 401) {
    esperar('Entre na sua conta para ver o mapa. <a href="/conta.html">Entrar</a>');
    return;
  }
  const eu = (await r.json()) as RespostaEu;
  if (!campanha || !eu.campanhas.some((c) => c.id === campanha)) {
    esperar('Campanha não encontrada. <a href="/conta.html">Escolher campanha</a>');
    return;
  }
  ligarControles();
  void manterAcesa();
  conectar();
}

void iniciar();
