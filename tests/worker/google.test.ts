import { env, SELF } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RespostaEu } from '../../src/shared/api';
import { destinoSeguro, retornoGoogle, type DependenciasGoogle } from '../../src/worker/google';
import { IdTokenInvalido, verificarIdToken, type ChavePublica } from '../../src/worker/id-token';
import { api, BASE, semear } from './ajuda';

const CLIENTE = 'cliente-teste.apps.googleusercontent.com';
const b64url = (b: Uint8Array | string): string =>
  btoa(typeof b === 'string' ? b : String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

let par: CryptoKeyPair;
let outro: CryptoKeyPair;
let chaves: ChavePublica[];

const gerar = (): Promise<CryptoKeyPair> =>
  crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  ) as Promise<CryptoKeyPair>;

beforeAll(async () => {
  par = await gerar();
  outro = await gerar();
  const jwk = (await crypto.subtle.exportKey('jwk', par.publicKey)) as ChavePublica;
  chaves = [{ ...jwk, kid: 'k1' }];
});
beforeEach(semear);

const agora = (): number => Math.floor(Date.now() / 1000);

async function assinar(
  dados: Record<string, unknown>,
  opcoes: { chave?: CryptoKey; kid?: string; alg?: string } = {},
): Promise<string> {
  const cab = b64url(
    JSON.stringify({ alg: opcoes.alg ?? 'RS256', kid: opcoes.kid ?? 'k1', typ: 'JWT' }),
  );
  const corpo = b64url(
    JSON.stringify({
      iss: 'https://accounts.google.com',
      aud: CLIENTE,
      sub: '1001',
      email: 'ana@exemplo.com',
      email_verified: true,
      name: 'Ana',
      picture: 'https://foto.exemplo/ana.png',
      iat: agora(),
      exp: agora() + 3600,
      nonce: 'n1',
      ...dados,
    }),
  );
  const ass = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    opcoes.chave ?? par.privateKey,
    new TextEncoder().encode(`${cab}.${corpo}`),
  );
  return `${cab}.${corpo}.${b64url(new Uint8Array(ass))}`;
}

const verificar = (token: string, nonce = 'n1') =>
  verificarIdToken(token, { chaves, clientId: CLIENTE, nonce });

describe('id_token do Google', () => {
  it('aceita um token válido e extrai as declarações', async () => {
    expect(await verificar(await assinar({}))).toEqual({
      sub: '1001',
      email: 'ana@exemplo.com',
      nome: 'Ana',
      avatarUrl: 'https://foto.exemplo/ana.png',
    });
  });

  it.each([
    [
      'assinatura de outra chave',
      async () => assinar({}, { chave: outro.privateKey }),
      'assinatura',
    ],
    ['chave desconhecida', async () => assinar({}, { kid: 'k9' }), 'chave'],
    ['alg none', async () => assinar({}, { alg: 'none' }), 'algoritmo'],
    ['outro emissor', async () => assinar({ iss: 'https://mal.exemplo' }), 'emissor'],
    ['outra audiência', async () => assinar({ aud: 'outro-app' }), 'audiência'],
    ['expirado', async () => assinar({ exp: agora() - 3600 }), 'expirado'],
    ['nonce diferente', async () => assinar({ nonce: 'outro' }), 'nonce'],
    ['e-mail não verificado', async () => assinar({ email_verified: false }), 'e-mail'],
  ])('recusa: %s', async (_, gerarToken, motivo) => {
    const t = await gerarToken();
    await expect(verificar(t)).rejects.toBeInstanceOf(IdTokenInvalido);
    await expect(verificar(t)).rejects.toThrow(motivo);
  });

  it('recusa lixo', async () => {
    await expect(verificar('a.b')).rejects.toThrow('formato');
    await expect(verificar('a.b.c')).rejects.toThrow();
  });

  it('foto só em https', async () => {
    const d = await verificar(await assinar({ picture: 'javascript:alert(1)' }));
    expect(d.avatarUrl).toBeNull();
  });
});

describe('destino depois do login', () => {
  it('só aceita caminhos do próprio site', () => {
    expect(destinoSeguro('/conta.html?convite=abc')).toBe('/conta.html?convite=abc');
    expect(destinoSeguro('//mal.exemplo/')).toBe('/conta.html');
    expect(destinoSeguro('/\\mal.exemplo')).toBe('/conta.html');
    expect(destinoSeguro('https://mal.exemplo/')).toBe('/conta.html');
    expect(destinoSeguro(null)).toBe('/conta.html');
  });
});

async function iniciar(
  volta = '/conta.html?convite=xyz',
): Promise<{ cookie: string; state: string; nonce: string; local: URL }> {
  const r = await SELF.fetch(`${BASE}/api/auth/google?volta=${encodeURIComponent(volta)}`, {
    redirect: 'manual',
  });
  expect(r.status).toBe(302);
  const local = new URL(r.headers.get('Location')!);
  const cookie = r.headers.get('Set-Cookie')!.split(';')[0]!;
  const estado = JSON.parse(atob(decodeURIComponent(cookie.slice('__Host-oauth='.length)))) as {
    s: string;
    n: string;
  };
  return { cookie, state: estado.s, nonce: estado.n, local };
}

const deps = (idToken: () => Promise<string>): DependenciasGoogle => ({
  trocarCodigo: async () => idToken(),
  chaves: async () => chaves,
});

const retorno = (cookie: string, consulta: string, d: DependenciasGoogle) => {
  const url = new URL(`${BASE}/api/auth/google/callback?${consulta}`);
  return retornoGoogle(env, new Request(url, { headers: { Cookie: cookie } }), url, d);
};

describe('fluxo do login Google', () => {
  it('informa que o Google está configurado', async () => {
    expect(await (await api('/api/auth/provedores')).json()).toEqual({ google: true });
  });

  it('redireciona ao Google com PKCE, state e nonce', async () => {
    const { local, state, nonce } = await iniciar();
    expect(local.origin).toBe('https://accounts.google.com');
    const p = local.searchParams;
    expect(p.get('client_id')).toBe(CLIENTE);
    expect(p.get('redirect_uri')).toBe('http://localhost/api/auth/google/callback');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('code_challenge')).toBeTruthy();
    expect(p.get('scope')).toBe('openid email profile');
    expect(p.get('state')).toBe(state);
    expect(p.get('nonce')).toBe(nonce);
  });

  it('cria o usuário, abre a sessão e volta para onde estava', async () => {
    const { cookie, state, nonce } = await iniciar();
    const r = await retorno(
      cookie,
      `code=c1&state=${state}`,
      deps(() => assinar({ nonce, sub: 'g-ana' })),
    );
    expect(r.status).toBe(302);
    expect(r.headers.get('Location')).toBe('/conta.html?convite=xyz');
    const sessao = r.headers
      .getSetCookie()
      .find((c) => c.startsWith('__Host-sessao='))!
      .split(';')[0]!;
    expect(r.headers.getSetCookie().some((c) => c.startsWith('__Host-oauth=;'))).toBe(true);

    // Identidade real: vale fora do host local também.
    const eu = (await (
      await SELF.fetch('https://nevoa.exemplo.workers.dev/api/eu', { headers: { Cookie: sessao } })
    ).json()) as RespostaEu;
    expect(eu.usuario).toMatchObject({ email: 'ana@exemplo.com', nome: 'Ana' });
    expect(eu.campanhas).toEqual([]); // quem não é membro não vê nada
  });

  it('no segundo login reaproveita o usuário e atualiza o nome', async () => {
    const a = await iniciar();
    await retorno(
      a.cookie,
      `code=c&state=${a.state}`,
      deps(() => assinar({ nonce: a.nonce, sub: 'g-bia', name: 'Bia' })),
    );
    const b = await iniciar();
    await retorno(
      b.cookie,
      `code=c&state=${b.state}`,
      deps(() => assinar({ nonce: b.nonce, sub: 'g-bia', name: 'Beatriz' })),
    );
    const linhas = await env.DB.prepare(
      "SELECT u.nome FROM usuarios u JOIN identidades i ON i.usuario_id = u.id WHERE i.provedor = 'google' AND i.sub = 'g-bia'",
    ).all<{ nome: string }>();
    expect(linhas.results).toEqual([{ nome: 'Beatriz' }]);
  });

  it('recusa state diferente, sem cookie, erro do Google e nonce de outro login', async () => {
    const { cookie, state, nonce } = await iniciar();
    const valido = deps(() => assinar({ nonce }));
    const erroLocal = '/conta.html?erro=google';
    expect((await retorno(cookie, 'code=c&state=outro', valido)).headers.get('Location')).toBe(
      erroLocal,
    );
    expect((await retorno('', `code=c&state=${state}`, valido)).headers.get('Location')).toBe(
      erroLocal,
    );
    expect((await retorno(cookie, 'error=access_denied', valido)).headers.get('Location')).toBe(
      erroLocal,
    );
    const r = await retorno(
      cookie,
      `code=c&state=${state}`,
      deps(() => assinar({ nonce: 'de-outro-login' })),
    );
    expect(r.headers.get('Location')).toBe(erroLocal);
    expect(r.headers.getSetCookie().some((c) => c.startsWith('__Host-sessao='))).toBe(false);
  });

  it('usuário desativado não entra', async () => {
    const a = await iniciar();
    await retorno(
      a.cookie,
      `code=c&state=${a.state}`,
      deps(() => assinar({ nonce: a.nonce, sub: 'g-caio' })),
    );
    await env.DB.prepare(
      "UPDATE usuarios SET ativo = 0 WHERE id = (SELECT usuario_id FROM identidades WHERE provedor = 'google' AND sub = 'g-caio')",
    ).run();
    const b = await iniciar();
    const r = await retorno(
      b.cookie,
      `code=c&state=${b.state}`,
      deps(() => assinar({ nonce: b.nonce, sub: 'g-caio' })),
    );
    expect(r.headers.get('Location')).toBe('/conta.html?erro=google');
  });
});
