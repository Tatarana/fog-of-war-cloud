/**
 * Validação do `id_token` do Google (docs/arquitetura-cloud.md §5.2): assinatura RS256 com as chaves públicas do
 * Google (JWKS, em cache), `iss`, `aud`, `exp`, `nonce` e `email_verified`.
 *
 * O Arctic só decodifica o token; a verificação é feita aqui, com WebCrypto.
 */

export const URL_JWKS_GOOGLE = 'https://www.googleapis.com/oauth2/v3/certs';
const EMISSORES = new Set(['https://accounts.google.com', 'accounts.google.com']);
/** Tolerância de relógio, em segundos. */
const FOLGA = 60;

export interface ChavePublica extends JsonWebKey {
  kid?: string;
}

export interface DeclaracoesGoogle {
  sub: string;
  email: string;
  nome: string;
  avatarUrl: string | null;
}

export class IdTokenInvalido extends Error {
  constructor(motivo: string) {
    super(`id_token inválido: ${motivo}`);
    this.name = 'IdTokenInvalido';
  }
}

const deBase64url = (s: string): Uint8Array => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

const jsonDe = (s: string): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(deBase64url(s)));
    if (v && typeof v === 'object') return v as Record<string, unknown>;
  } catch {
    /* cai no erro abaixo */
  }
  throw new IdTokenInvalido('formato');
};

export interface OpcoesVerificacao {
  chaves: readonly ChavePublica[];
  clientId: string;
  nonce: string;
  /** Agora, em segundos (para testes). */
  agora?: number;
}

export async function verificarIdToken(
  idToken: string,
  op: OpcoesVerificacao,
): Promise<DeclaracoesGoogle> {
  const partes = idToken.split('.');
  if (partes.length !== 3) throw new IdTokenInvalido('formato');
  const [h, p, a] = partes as [string, string, string];
  const cabecalho = jsonDe(h);
  if (cabecalho['alg'] !== 'RS256') throw new IdTokenInvalido('algoritmo');
  const jwk = op.chaves.find((k) => k.kid === cabecalho['kid']);
  if (!jwk) throw new IdTokenInvalido('chave desconhecida');

  const chave = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true } as JsonWebKey,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    chave,
    deBase64url(a),
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!ok) throw new IdTokenInvalido('assinatura');

  const c = jsonDe(p);
  const agora = op.agora ?? Math.floor(Date.now() / 1000);
  if (!EMISSORES.has(String(c['iss']))) throw new IdTokenInvalido('emissor');
  const aud = c['aud'];
  if (Array.isArray(aud) ? !aud.includes(op.clientId) : aud !== op.clientId)
    throw new IdTokenInvalido('audiência');
  if (typeof c['exp'] !== 'number' || c['exp'] + FOLGA < agora)
    throw new IdTokenInvalido('expirado');
  if (typeof c['iat'] === 'number' && c['iat'] - FOLGA > agora)
    throw new IdTokenInvalido('emitido no futuro');
  if (!op.nonce || c['nonce'] !== op.nonce) throw new IdTokenInvalido('nonce');
  if (c['email_verified'] !== true) throw new IdTokenInvalido('e-mail não verificado');
  if (typeof c['sub'] !== 'string' || !c['sub'] || typeof c['email'] !== 'string')
    throw new IdTokenInvalido('declarações');

  const email = c['email'];
  return {
    sub: c['sub'],
    email,
    nome:
      typeof c['name'] === 'string' && c['name'] ? c['name'].slice(0, 80) : email.split('@')[0]!,
    avatarUrl:
      typeof c['picture'] === 'string' && c['picture'].startsWith('https://') ? c['picture'] : null,
  };
}

/* ---------- chaves do Google, em cache ---------- */

let cache: { chaves: ChavePublica[]; validoAte: number } | null = null;

/** Chaves públicas do Google. Respeita o `max-age` da resposta (máx. 1 dia). */
export async function chavesDoGoogle(buscar: typeof fetch = fetch): Promise<ChavePublica[]> {
  if (cache && cache.validoAte > Date.now()) return cache.chaves;
  const r = await buscar(URL_JWKS_GOOGLE);
  if (!r.ok) throw new Error(`JWKS do Google: HTTP ${r.status}`);
  const { keys } = (await r.json()) as { keys: ChavePublica[] };
  const maxAge = /max-age=(\d+)/.exec(r.headers.get('Cache-Control') ?? '')?.[1];
  const segundos = Math.min(Number(maxAge ?? 3600), 86400);
  cache = { chaves: keys, validoAte: Date.now() + segundos * 1000 };
  return keys;
}

/** Só para testes. */
export const esquecerChaves = (): void => {
  cache = null;
};
