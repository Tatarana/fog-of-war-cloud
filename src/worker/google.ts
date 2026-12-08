/**
 * Login com Google (docs/arquitetura-cloud.md §5.2): OpenID Connect Authorization Code com PKCE, `state` e
 * `nonce`. O Arctic monta a URL e troca o código; o `id_token` é validado em `id-token.ts`.
 *
 * 1. GET /api/auth/google?volta=/caminho → guarda state, verificador PKCE e nonce num cookie curto e
 *    redireciona ao Google.
 * 2. GET /api/auth/google/callback → confere o state, troca o código, valida o id_token, cria ou reaproveita
 *    o usuário (identificado por provedor + sub) e abre a sessão.
 */
import { Google, generateCodeVerifier, generateState } from 'arctic';
import { tokenAleatorio } from './cripto';
import { sqlEvento } from './eventos';
import { erro } from './http';
import {
  chavesDoGoogle,
  verificarIdToken,
  type ChavePublica,
  type DeclaracoesGoogle,
} from './id-token';
import { criarSessao } from './sessoes';

const COOKIE_OAUTH = '__Host-oauth';
const VALIDADE_OAUTH = 10 * 60; // segundos
const CAMINHO_RETORNO = '/api/auth/google/callback';
const DESTINO_PADRAO = '/conta.html';

export const googleConfigurado = (env: Env): boolean =>
  !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET && !!env.APP_URL;

const cliente = (env: Env): Google =>
  new Google(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.APP_URL + CAMINHO_RETORNO);

/** Só caminhos do próprio site (evita redirecionamento aberto). */
export const destinoSeguro = (v: string | null): string =>
  v && /^\/(?![/\\])[\x21-\x7e]*$/.test(v) && v.length <= 300 ? v : DESTINO_PADRAO;

interface EstadoOAuth {
  s: string;
  v: string;
  n: string;
  volta: string;
}

const cookieOAuth = (valor: string, maxAge: number): string =>
  `${COOKIE_OAUTH}=${valor}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

function lerEstado(req: Request): EstadoOAuth | null {
  for (const parte of (req.headers.get('Cookie') ?? '').split(';')) {
    const [nome, ...resto] = parte.trim().split('=');
    if (nome !== COOKIE_OAUTH) continue;
    try {
      const e = JSON.parse(atob(decodeURIComponent(resto.join('=')))) as Partial<EstadoOAuth>;
      if (typeof e.s === 'string' && typeof e.v === 'string' && typeof e.n === 'string')
        return { s: e.s, v: e.v, n: e.n, volta: destinoSeguro(e.volta ?? null) };
    } catch {
      return null;
    }
  }
  return null;
}

const redirecionar = (local: string, cookies: string[] = []): Response => {
  const h = new Headers({ Location: local, 'Cache-Control': 'no-store' });
  for (const c of cookies) h.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers: h });
};

/** GET /api/auth/google */
export function iniciarGoogle(env: Env, url: URL): Response {
  if (!googleConfigurado(env)) return erro(503, 'Login Google não configurado neste ambiente.');
  const estado: EstadoOAuth = {
    s: generateState(),
    v: generateCodeVerifier(),
    n: tokenAleatorio(),
    volta: destinoSeguro(url.searchParams.get('volta')),
  };
  const destino = cliente(env).createAuthorizationURL(estado.s, estado.v, [
    'openid',
    'email',
    'profile',
  ]);
  destino.searchParams.set('nonce', estado.n);
  destino.searchParams.set('prompt', 'select_account');
  return redirecionar(destino.toString(), [
    cookieOAuth(encodeURIComponent(btoa(JSON.stringify(estado))), VALIDADE_OAUTH),
  ]);
}

/** Dependências externas do retorno (substituídas nos testes). */
export interface DependenciasGoogle {
  trocarCodigo: (env: Env, codigo: string, verificador: string) => Promise<string>;
  chaves: () => Promise<readonly ChavePublica[]>;
}

const PADRAO: DependenciasGoogle = {
  trocarCodigo: async (env, codigo, verificador) =>
    (await cliente(env).validateAuthorizationCode(codigo, verificador)).idToken(),
  chaves: () => chavesDoGoogle(),
};

/**
 * Usuário da identidade Google. No primeiro login cria o usuário; depois atualiza nome e foto.
 * Devolve `null` se o usuário estiver desativado.
 */
export async function usuarioDoGoogle(env: Env, d: DeclaracoesGoogle): Promise<string | null> {
  const existente = await env.DB.prepare(
    `SELECT u.id, u.ativo FROM identidades i JOIN usuarios u ON u.id = i.usuario_id
      WHERE i.provedor = 'google' AND i.sub = ?`,
  )
    .bind(d.sub)
    .first<{ id: string; ativo: number }>();
  if (existente) {
    if (!existente.ativo) return null;
    await env.DB.batch([
      env.DB.prepare('UPDATE usuarios SET nome = ?, avatar_url = ?, email = ? WHERE id = ?').bind(
        d.nome,
        d.avatarUrl,
        d.email,
        existente.id,
      ),
      env.DB.prepare(
        "UPDATE identidades SET email_provedor = ? WHERE provedor = 'google' AND sub = ?",
      ).bind(d.email, d.sub),
    ]);
    return existente.id;
  }
  const id = crypto.randomUUID();
  const agora = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO usuarios (id, email, nome, avatar_url, criado_em) VALUES (?, ?, ?, ?, ?)',
    ).bind(id, d.email, d.nome, d.avatarUrl, agora),
    env.DB.prepare(
      "INSERT INTO identidades (usuario_id, provedor, sub, email_provedor, criado_em) VALUES (?, 'google', ?, ?, ?)",
    ).bind(id, d.sub, d.email, agora),
    sqlEvento(env, { usuarioId: id, tipo: 'usuario_criado', detalhe: { provedor: 'google' } }),
  ]);
  return id;
}

/** GET /api/auth/google/callback */
export async function retornoGoogle(
  env: Env,
  req: Request,
  url: URL,
  deps: DependenciasGoogle = PADRAO,
): Promise<Response> {
  const apagar = cookieOAuth('', 0);
  const falha = (motivo: string): Response => {
    console.warn('Login Google recusado:', motivo);
    return redirecionar(`${DESTINO_PADRAO}?erro=google`, [apagar]);
  };
  if (!googleConfigurado(env)) return erro(503, 'Login Google não configurado neste ambiente.');
  const estado = lerEstado(req);
  const codigo = url.searchParams.get('code');
  if (url.searchParams.get('error')) return falha(`Google: ${url.searchParams.get('error')}`);
  if (!estado) return falha('sem cookie de estado');
  if (!codigo || url.searchParams.get('state') !== estado.s) return falha('state diferente');

  let declaracoes: DeclaracoesGoogle;
  try {
    const idToken = await deps.trocarCodigo(env, codigo, estado.v);
    declaracoes = await verificarIdToken(idToken, {
      chaves: await deps.chaves(),
      clientId: env.GOOGLE_CLIENT_ID,
      nonce: estado.n,
    });
  } catch (e) {
    return falha((e as Error).message);
  }

  const usuarioId = await usuarioDoGoogle(env, declaracoes);
  if (!usuarioId) return falha('usuário desativado');
  const sessao = await criarSessao(env, usuarioId, req);
  await env.DB.batch([
    sqlEvento(env, { usuarioId, tipo: 'login', detalhe: { provedor: 'google' } }),
  ]);
  return redirecionar(estado.volta, [apagar, sessao]);
}
