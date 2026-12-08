import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RespostaEu } from '../../src/shared/api';
import { ambienteDeDesenvolvimento } from '../../src/worker/dev';
import { cookieDe, api, entrar, semear } from './ajuda';
import { sha256 } from '../../src/worker/cripto';

beforeEach(semear);

describe('login de desenvolvimento', () => {
  it('lista os usuários dev e cria uma sessão real', async () => {
    const lista = await api('/api/auth/dev');
    expect(lista.status).toBe(200);
    expect(await lista.json()).toContainEqual({ email: 'mestre@dev.local', nome: 'Mestre' });

    const cookie = await entrar('mestre@dev.local');
    expect(cookie).toMatch(/^__Host-sessao=[A-Za-z0-9_-]{43}$/);
    const eu = (await (await api('/api/eu', { cookie })).json()) as RespostaEu;
    expect(eu.usuario.email).toBe('mestre@dev.local');
    expect(eu.campanhas).toEqual([{ id: 'c1', nome: 'Cripta', papel: 'mestre' }]);
    expect(eu.podeCriarCampanha).toBe(false);
  });

  it('o cookie é HttpOnly, Secure, SameSite=Lax e o banco guarda só o hash', async () => {
    const r = await SELF.fetch('http://localhost/api/auth/dev/entrar', {
      method: 'POST',
      headers: { Origin: 'http://localhost' },
      body: JSON.stringify({ email: 'dono@dev.local' }),
    });
    const sc = r.headers.get('Set-Cookie')!;
    expect(sc).toContain('HttpOnly');
    expect(sc).toContain('Secure');
    expect(sc).toContain('SameSite=Lax');
    expect(sc).toContain('Path=/');
    const token = cookieDe(r).split('=')[1]!;
    const linhas = await env.DB.prepare('SELECT id_hash FROM sessoes').all<{ id_hash: string }>();
    expect(linhas.results.map((l) => l.id_hash)).toContain(await sha256(token));
    expect(linhas.results.map((l) => l.id_hash)).not.toContain(token);
  });

  it('não existe fora de um host local', async () => {
    expect((await SELF.fetch('https://nevoa.exemplo.workers.dev/api/auth/dev')).status).toBe(404);
    const r = await SELF.fetch('https://nevoa.exemplo.workers.dev/api/auth/dev/entrar', {
      method: 'POST',
      headers: { Origin: 'https://nevoa.exemplo.workers.dev' },
      body: JSON.stringify({ email: 'dono@dev.local' }),
    });
    expect(r.status).toBe(404);
  });

  it('a trava dupla exige DEV_LOGIN=1 e host local', () => {
    const local = new URL('http://localhost:5173/');
    expect(ambienteDeDesenvolvimento({ DEV_LOGIN: '1' }, local)).toBe(true);
    expect(ambienteDeDesenvolvimento({ DEV_LOGIN: '' }, local)).toBe(false);
    expect(ambienteDeDesenvolvimento({ DEV_LOGIN: '1' }, new URL('https://x.workers.dev/'))).toBe(
      false,
    );
    expect(
      ambienteDeDesenvolvimento({ DEV_LOGIN: '1' }, new URL('https://a-b.trycloudflare.com/')),
    ).toBe(true);
  });

  it('usuário só com identidade dev não vale fora do ambiente local', async () => {
    const cookie = await entrar('dono@dev.local');
    const r = await SELF.fetch('https://nevoa.exemplo.workers.dev/api/eu', {
      headers: { Cookie: cookie },
    });
    expect(r.status).toBe(401);
  });

  it('recusa usuário que não é dev', async () => {
    const r = await api('/api/auth/dev/entrar', {
      metodo: 'POST',
      corpo: { email: 'real@exemplo.com' },
    });
    expect(r.status).toBe(404);
  });
});

describe('sessões', () => {
  it('sem cookie, ou com cookie inválido, a API pede login', async () => {
    expect((await api('/api/eu')).status).toBe(401);
    expect((await api('/api/eu', { cookie: '__Host-sessao=lixo' })).status).toBe(401);
    expect((await api('/api/eu', { cookie: '__Host-sessao=' + 'A'.repeat(43) })).status).toBe(401);
  });

  it('sair revoga a sessão no banco', async () => {
    const cookie = await entrar('jogador@dev.local');
    const r = await api('/api/sair', { cookie, metodo: 'POST' });
    expect(r.headers.get('Set-Cookie')).toContain('Max-Age=0');
    expect((await api('/api/eu', { cookie })).status).toBe(401);
  });

  it('sair de todos revoga todas as sessões do usuário', async () => {
    const a = await entrar('jogador@dev.local');
    const b = await entrar('jogador@dev.local');
    await api('/api/sair-de-todos', { cookie: a, metodo: 'POST' });
    expect((await api('/api/eu', { cookie: b })).status).toBe(401);
  });

  it('sessão expirada não vale', async () => {
    const cookie = await entrar('jogador@dev.local');
    await env.DB.prepare('UPDATE sessoes SET expira_em = ?')
      .bind(Date.now() - 1)
      .run();
    expect((await api('/api/eu', { cookie })).status).toBe(401);
  });

  it('renova a validade (e o cookie) quando o último uso é antigo', async () => {
    const cookie = await entrar('jogador@dev.local');
    const hash = await sha256(cookie.split('=')[1]!);
    await env.DB.prepare('UPDATE sessoes SET ultimo_uso = ?, expira_em = ? WHERE id_hash = ?')
      .bind(Date.now() - 2 * 60 * 60 * 1000, Date.now() + 1000, hash)
      .run();
    const r = await api('/api/eu', { cookie });
    expect(r.status).toBe(200);
    expect(r.headers.get('Set-Cookie')).toContain('Max-Age=2592000');
    const s = await env.DB.prepare('SELECT expira_em FROM sessoes WHERE id_hash = ?')
      .bind(hash)
      .first<{ expira_em: number }>();
    expect(s!.expira_em).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
  });

  it('usuário desativado perde o acesso', async () => {
    const cookie = await entrar('jogador@dev.local');
    await env.DB.prepare("UPDATE usuarios SET ativo = 0 WHERE id = 'u-jogador'").run();
    expect((await api('/api/eu', { cookie })).status).toBe(401);
  });
});

describe('CSRF', () => {
  it('recusa alteração sem Origin ou de outra origem', async () => {
    const cookie = await entrar('dono@dev.local');
    const corpo = { nome: 'Nova' };
    expect(
      (await api('/api/campanhas', { cookie, metodo: 'POST', corpo, origem: null })).status,
    ).toBe(403);
    expect(
      (
        await api('/api/campanhas', {
          cookie,
          metodo: 'POST',
          corpo,
          origem: 'https://mal.exemplo',
        })
      ).status,
    ).toBe(403);
    expect((await api('/api/campanhas', { cookie, metodo: 'POST', corpo })).status).toBe(201);
  });
});
