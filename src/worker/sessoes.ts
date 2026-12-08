/**
 * Sessões (docs/arquitetura-cloud.md §5.2): token opaco de 256 bits no cookie `__Host-sessao`
 * (HttpOnly, Secure, SameSite=Lax), guardado no D1 só como hash, com validade deslizante de 30 dias.
 */
import type { Usuario } from '../shared/api';
import { TOKEN_VALIDO, sha256, tokenAleatorio } from './cripto';
import { ambienteDeDesenvolvimento } from './dev';

export const COOKIE_SESSAO = '__Host-sessao';
export const DURACAO_SESSAO = 30 * 24 * 60 * 60 * 1000;
/** A validade só é renovada se o último uso tiver mais de 1 h (evita uma escrita por requisição). */
const RENOVAR_APOS = 60 * 60 * 1000;

export const cookieDeSessao = (token: string, maxAgeMs: number): string =>
  `${COOKIE_SESSAO}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}`;

export const cookieApagado = (): string => cookieDeSessao('', 0);

/** Token da sessão no header Cookie, se tiver o formato certo. */
export function tokenDoCookie(req: Request): string | null {
  const header = req.headers.get('Cookie') ?? '';
  for (const parte of header.split(';')) {
    const [nome, ...resto] = parte.trim().split('=');
    if (nome === COOKIE_SESSAO) {
      const v = resto.join('=');
      return TOKEN_VALIDO.test(v) ? v : null;
    }
  }
  return null;
}

/** Cria uma sessão e devolve o header `Set-Cookie`. */
export async function criarSessao(env: Env, usuarioId: string, req: Request): Promise<string> {
  const token = tokenAleatorio();
  const agora = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO sessoes (id_hash, usuario_id, criada_em, expira_em, ultimo_uso, user_agent)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(
      await sha256(token),
      usuarioId,
      agora,
      agora + DURACAO_SESSAO,
      agora,
      (req.headers.get('User-Agent') ?? '').slice(0, 200),
    ),
    env.DB.prepare('UPDATE usuarios SET ultimo_login = ? WHERE id = ?').bind(agora, usuarioId),
  ]);
  return cookieDeSessao(token, DURACAO_SESSAO);
}

export interface SessaoAtual {
  usuario: Usuario;
  /** Header `Set-Cookie` para renovar o cookie, quando a validade foi estendida. */
  renovarCookie: string | null;
}

interface LinhaSessao {
  expira_em: number;
  ultimo_uso: number;
  id: string;
  email: string;
  nome: string;
  avatar_url: string | null;
  tem_identidade_real: number;
}

/** Usuário da sessão do cookie, ou `null` (sem cookie, expirada, revogada ou usuário inativo). */
export async function sessaoAtual(env: Env, req: Request): Promise<SessaoAtual | null> {
  const token = tokenDoCookie(req);
  if (!token) return null;
  const hash = await sha256(token);
  const linha = await env.DB.prepare(
    `SELECT s.expira_em, s.ultimo_uso, u.id, u.email, u.nome, u.avatar_url,
            EXISTS (SELECT 1 FROM identidades i WHERE i.usuario_id = u.id AND i.provedor <> 'dev')
              AS tem_identidade_real
       FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.id_hash = ? AND s.revogada = 0 AND u.ativo = 1`,
  )
    .bind(hash)
    .first<LinhaSessao>();
  const agora = Date.now();
  if (!linha || linha.expira_em <= agora) return null;
  // Usuários só com identidade 'dev' não valem fora do ambiente local (docs/ambiente-local.md §7.1).
  if (!linha.tem_identidade_real && !ambienteDeDesenvolvimento(env, new URL(req.url))) return null;

  let renovarCookie: string | null = null;
  if (agora - linha.ultimo_uso > RENOVAR_APOS) {
    await env.DB.prepare('UPDATE sessoes SET ultimo_uso = ?, expira_em = ? WHERE id_hash = ?')
      .bind(agora, agora + DURACAO_SESSAO, hash)
      .run();
    renovarCookie = cookieDeSessao(token, DURACAO_SESSAO);
  }
  return {
    usuario: { id: linha.id, email: linha.email, nome: linha.nome, avatarUrl: linha.avatar_url },
    renovarCookie,
  };
}

/** Encerra a sessão do cookie (logout). */
export async function revogarSessao(env: Env, req: Request): Promise<void> {
  const token = tokenDoCookie(req);
  if (!token) return;
  await env.DB.prepare('UPDATE sessoes SET revogada = 1 WHERE id_hash = ?')
    .bind(await sha256(token))
    .run();
}

/** Encerra todas as sessões do usuário ("sair de todos os aparelhos"). */
export async function revogarTodas(env: Env, usuarioId: string): Promise<void> {
  await env.DB.prepare('UPDATE sessoes SET revogada = 1 WHERE usuario_id = ? AND revogada = 0')
    .bind(usuarioId)
    .run();
}
