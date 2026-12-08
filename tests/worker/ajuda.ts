import { env, SELF } from 'cloudflare:test';

export const BASE = 'http://localhost';

/**
 * Usuários fictícios com identidade 'dev' (como no seeds/dev.sql) e um usuário com identidade Google.
 * O banco persiste entre os testes de um mesmo arquivo: por isso a campanha c1 volta ao estado inicial.
 */
export async function semear(): Promise<void> {
  const t = 1767225600000;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM membros WHERE campanha_id = 'c1'"),
    env.DB.prepare('UPDATE usuarios SET ativo = 1'),
    env.DB.prepare(
      `INSERT OR IGNORE INTO usuarios (id, email, nome, criado_em) VALUES
        ('u-dono', 'dono@dev.local', 'Dona', ?), ('u-mestre', 'mestre@dev.local', 'Mestre', ?),
        ('u-jogador', 'jogador@dev.local', 'Jogador', ?), ('u-fora', 'fora@dev.local', 'De Fora', ?),
        ('u-google', 'real@exemplo.com', 'Real', ?)`,
    ).bind(t, t, t, t, t),
    env.DB.prepare(
      `INSERT OR IGNORE INTO identidades (usuario_id, provedor, sub, criado_em) VALUES
        ('u-dono', 'dev', 'dono', ?), ('u-mestre', 'dev', 'mestre', ?), ('u-jogador', 'dev', 'jogador', ?),
        ('u-fora', 'dev', 'fora', ?), ('u-google', 'google', '1234567890', ?)`,
    ).bind(t, t, t, t, t),
    env.DB.prepare(
      "INSERT OR IGNORE INTO campanhas (id, nome, criado_em) VALUES ('c1', 'Cripta', ?)",
    ).bind(t),
    env.DB.prepare(
      `INSERT OR IGNORE INTO membros (campanha_id, usuario_id, papel, criado_em) VALUES
        ('c1', 'u-dono', 'dono', ?), ('c1', 'u-mestre', 'mestre', ?), ('c1', 'u-jogador', 'jogador', ?)`,
    ).bind(t, t, t),
  ]);
}

/** Valor `nome=valor` do Set-Cookie. */
export const cookieDe = (r: Response): string => (r.headers.get('Set-Cookie') ?? '').split(';')[0]!;

export async function entrar(email: string, base = BASE): Promise<string> {
  const r = await SELF.fetch(`${base}/api/auth/dev/entrar`, {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (r.status !== 200) throw new Error(`login falhou: ${r.status} ${await r.text()}`);
  return cookieDe(r);
}

/** Requisição à API com cookie e Origin da própria origem. */
export function api(
  caminho: string,
  opcoes: { cookie?: string; metodo?: string; corpo?: unknown; origem?: string | null } = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opcoes.cookie) headers['Cookie'] = opcoes.cookie;
  if (opcoes.origem !== null) headers['Origin'] = opcoes.origem ?? BASE;
  if (opcoes.corpo !== undefined) headers['Content-Type'] = 'application/json';
  return SELF.fetch(BASE + caminho, {
    method: opcoes.metodo ?? 'GET',
    headers,
    ...(opcoes.corpo !== undefined ? { body: JSON.stringify(opcoes.corpo) } : {}),
  });
}
