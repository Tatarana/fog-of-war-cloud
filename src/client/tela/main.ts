/**
 * Tela (TV ou monitor), docs/arquitetura-cloud.md §2.2. Endereço: /tela.html.
 *
 * - Pareada: a TV gera e guarda o próprio token; mostra um código de 6 dígitos (e QR) até o mestre confirmar.
 * - Link aberto (emergência): /tela.html#link=<token>. O token fica no fragmento, que não vai ao servidor.
 *
 * O token vai em `Authorization: Bearer` nas requisições e no subprotocolo do WebSocket, nunca na URL.
 */
import { renderSVG } from 'uqr';
import { esperar, iniciarVisor } from '../ver/visor';

const CHAVE_TOKEN = 'nevoa-tela-token';
const CHAVE_CODIGO = 'nevoa-tela-codigo';
const CONSULTA_MS = 3000;

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

function tokenNovo(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const autorizacao = (token: string): Record<string, string> => ({
  Authorization: `Bearer ${token}`,
});

async function estado(token: string): Promise<number> {
  try {
    return (await fetch('/api/telas/eu', { headers: autorizacao(token) })).status;
  } catch {
    return 0; // sem rede
  }
}

function assistir(token: string, aoRecusar: () => void): void {
  $('parear').hidden = true;
  $('zc').hidden = false;
  esperar('Aguardando o mestre começar a transmitir…');
  iniciarVisor({
    caminhoWs: '/api/telas/ao-vivo',
    protocolos: ['nevoa', token],
    urlImagem: (hash) => `/api/telas/imagens/${hash}`,
    headersImagem: autorizacao(token),
    aoRecusar,
    acessoValido: async () => {
      const s = await estado(token);
      return s === 0 ? null : s === 200;
    },
  });
}

/* ---------- link aberto ---------- */

function tokenDoLink(): string | null {
  return new URLSearchParams(location.hash.slice(1)).get('link');
}

async function viaLink(token: string): Promise<void> {
  if ((await estado(token)) !== 200) {
    esperar('Este link aberto foi desligado ou trocado. Peça o link novo ao mestre.');
    return;
  }
  assistir(token, () =>
    esperar('O link aberto foi desligado ou trocado. Peça o link novo ao mestre.'),
  );
}

/* ---------- pareamento ---------- */

interface CodigoGuardado {
  codigo: string;
  expiraEm: number;
}

function mostrarCodigo(c: CodigoGuardado): void {
  $('zc').hidden = true; // zoom não faz sentido na tela de pareamento
  $('codigo').textContent = `${c.codigo.slice(0, 3)} ${c.codigo.slice(3)}`;
  const url = `${location.origin}/conta.html?parear=${c.codigo}`;
  $('qr').innerHTML = renderSVG(url, { border: 2 }); // SVG gerado pela biblioteca a partir da nossa URL
  esperar(null);
  $('parear').hidden = false;
}

/** `'trocar'`: este token já foi usado por uma tela (revogada); a TV precisa de um token novo. */
async function pedirCodigo(token: string): Promise<CodigoGuardado | 'trocar' | null> {
  const r = await fetch('/api/telas/pareamentos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  }).catch(() => null);
  if (r?.status === 409) return 'trocar';
  if (!r?.ok) return null;
  const c = (await r.json()) as CodigoGuardado;
  localStorage.setItem(CHAVE_CODIGO, JSON.stringify(c));
  return c;
}

function codigoGuardado(): CodigoGuardado | null {
  try {
    const c = JSON.parse(localStorage.getItem(CHAVE_CODIGO) ?? 'null') as CodigoGuardado | null;
    return c && c.expiraEm > Date.now() + 15_000 ? c : null;
  } catch {
    return null;
  }
}

function esquecerTela(): void {
  localStorage.removeItem(CHAVE_TOKEN);
  localStorage.removeItem(CHAVE_CODIGO);
}

async function parear(): Promise<void> {
  let token = localStorage.getItem(CHAVE_TOKEN);
  if (!token) {
    token = tokenNovo();
    localStorage.setItem(CHAVE_TOKEN, token);
  }
  for (;;) {
    const s = await estado(token);
    if (s === 200) {
      localStorage.removeItem(CHAVE_CODIGO);
      assistir(token, () => {
        // Revogada pelo mestre: volta a mostrar um código novo.
        esquecerTela();
        location.reload();
      });
      return;
    }
    if (s === 0) {
      esperar('Sem conexão com o servidor. Tentando de novo…');
    } else {
      // 202 (aguardando) ou 401 (desconhecida, código vencido): garante um código válido na tela.
      const c = (s === 202 && codigoGuardado()) || (await pedirCodigo(token));
      if (c === 'trocar') {
        esquecerTela();
        token = tokenNovo();
        localStorage.setItem(CHAVE_TOKEN, token);
        continue;
      }
      if (c) mostrarCodigo(c);
      else esperar('Não consegui gerar o código. Tentando de novo…');
    }
    await new Promise((ok) => setTimeout(ok, CONSULTA_MS));
  }
}

const link = tokenDoLink();
if (link) void viaLink(link);
else void parear();
