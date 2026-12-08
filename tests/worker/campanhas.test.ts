import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { InfoConvite, Membro, RespostaConvite, RespostaEu } from '../../src/shared/api';
import { ehAdmin } from '../../src/worker/campanhas';
import { sha256 } from '../../src/worker/cripto';
import { api, entrar, semear } from './ajuda';

beforeEach(semear);

const convidar = async (cookie: string, corpo: unknown): Promise<Response> =>
  api('/api/campanhas/c1/convites', { cookie, metodo: 'POST', corpo });

describe('campanhas', () => {
  it('ADMIN_EMAILS aceita lista com espaços e maiúsculas', () => {
    const e = { ADMIN_EMAILS: 'dono@dev.local, Admin2@Dev.Local' };
    expect(ehAdmin(e, 'DONO@dev.local')).toBe(true);
    expect(ehAdmin(e, 'admin2@dev.local')).toBe(true);
    expect(ehAdmin(e, 'mestre@dev.local')).toBe(false);
    expect(ehAdmin({ ADMIN_EMAILS: '' }, '')).toBe(false);
  });

  it('administrador cria campanha e vira dono', async () => {
    const cookie = await entrar('dono@dev.local');
    const r = await api('/api/campanhas', { cookie, metodo: 'POST', corpo: { nome: '  Torre  ' } });
    expect(r.status).toBe(201);
    const c = (await r.json()) as { id: string; nome: string; papel: string };
    expect(c).toMatchObject({ nome: 'Torre', papel: 'dono' });
    const eu = (await (await api('/api/eu', { cookie })).json()) as RespostaEu;
    expect(eu.campanhas.map((x) => x.nome)).toEqual(['Cripta', 'Torre']);
    const ev = await env.DB.prepare(
      "SELECT count(*) AS n FROM eventos WHERE tipo = 'campanha_criada'",
    ).first<{
      n: number;
    }>();
    expect(ev!.n).toBe(1);
  });

  it('quem não é administrador não cria campanha', async () => {
    const cookie = await entrar('mestre@dev.local');
    expect(
      (await api('/api/campanhas', { cookie, metodo: 'POST', corpo: { nome: 'X' } })).status,
    ).toBe(403);
  });

  it('valida o nome', async () => {
    const cookie = await entrar('dono@dev.local');
    expect(
      (await api('/api/campanhas', { cookie, metodo: 'POST', corpo: { nome: ' ' } })).status,
    ).toBe(400);
    expect(
      (await api('/api/campanhas', { cookie, metodo: 'POST', corpo: { nome: 'x'.repeat(81) } }))
        .status,
    ).toBe(400);
  });

  it('quem não é membro não vê a campanha (404, não 403)', async () => {
    const cookie = await entrar('fora@dev.local');
    expect((await api('/api/campanhas/c1', { cookie })).status).toBe(404);
    const eu = (await (await api('/api/eu', { cookie })).json()) as RespostaEu;
    expect(eu.campanhas).toEqual([]);
  });

  it('jogador vê a campanha, mas não a lista de membros', async () => {
    const cookie = await entrar('jogador@dev.local');
    expect(await (await api('/api/campanhas/c1', { cookie })).json()).toMatchObject({
      papel: 'jogador',
    });
    expect((await api('/api/campanhas/c1/membros', { cookie })).status).toBe(403);
  });

  it('mestre lista os membros', async () => {
    const cookie = await entrar('mestre@dev.local');
    const membros = (await (await api('/api/campanhas/c1/membros', { cookie })).json()) as Membro[];
    expect(membros.map((m) => m.papel).sort()).toEqual(['dono', 'jogador', 'mestre']);
  });

  it('só o dono remove membros, e o último dono não sai', async () => {
    const mestre = await entrar('mestre@dev.local');
    expect(
      (await api('/api/campanhas/c1/membros/u-jogador', { cookie: mestre, metodo: 'DELETE' }))
        .status,
    ).toBe(403);
    const dono = await entrar('dono@dev.local');
    expect(
      (await api('/api/campanhas/c1/membros/u-dono', { cookie: dono, metodo: 'DELETE' })).status,
    ).toBe(409);
    expect(
      (await api('/api/campanhas/c1/membros/u-jogador', { cookie: dono, metodo: 'DELETE' })).status,
    ).toBe(204);
    const jogador = await entrar('jogador@dev.local');
    expect((await api('/api/campanhas/c1', { cookie: jogador })).status).toBe(404);
  });

  it('método errado numa rota existente dá 405', async () => {
    const cookie = await entrar('dono@dev.local');
    expect((await api('/api/campanhas/c1', { cookie, metodo: 'DELETE' })).status).toBe(405);
  });
});

describe('convites', () => {
  it('dono convida jogador; outra pessoa aceita e entra como jogador', async () => {
    const dono = await entrar('dono@dev.local');
    const r = await convidar(dono, { papel: 'jogador' });
    expect(r.status).toBe(201);
    const { token } = (await r.json()) as RespostaConvite;
    const linha = await env.DB.prepare('SELECT token_hash FROM convites WHERE token_hash = ?')
      .bind(await sha256(token))
      .first<{ token_hash: string }>();
    expect(linha).not.toBeNull(); // o banco guarda o hash, não o token

    const fora = await entrar('fora@dev.local');
    const info = (await (
      await api(`/api/convites/${token}`, { cookie: fora })
    ).json()) as InfoConvite;
    expect(info).toMatchObject({
      campanha: { id: 'c1', nome: 'Cripta' },
      papel: 'jogador',
      jaMembro: false,
    });
    const aceito = await api(`/api/convites/${token}/aceitar`, { cookie: fora, metodo: 'POST' });
    expect(await aceito.json()).toMatchObject({ id: 'c1', papel: 'jogador' });
    expect((await api('/api/campanhas/c1', { cookie: fora })).status).toBe(200);
  });

  it('respeita o limite de usos', async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO usuarios (id, email, nome, criado_em) VALUES ('u-outro', 'outro@dev.local', 'Outro', 0)",
      ),
      env.DB.prepare(
        "INSERT OR IGNORE INTO identidades (usuario_id, provedor, sub, criado_em) VALUES ('u-outro', 'dev', 'outro', 0)",
      ),
    ]);
    const dono = await entrar('dono@dev.local');
    const { token } = (await (
      await convidar(dono, { papel: 'jogador', usosMax: 1 })
    ).json()) as RespostaConvite;
    const fora = await entrar('fora@dev.local');
    expect(
      (await api(`/api/convites/${token}/aceitar`, { cookie: fora, metodo: 'POST' })).status,
    ).toBe(200);
    const outro = await entrar('outro@dev.local');
    expect((await api(`/api/convites/${token}`, { cookie: outro })).status).toBe(404);
    expect(
      (await api(`/api/convites/${token}/aceitar`, { cookie: outro, metodo: 'POST' })).status,
    ).toBe(404);
  });

  it('convite expirado não vale', async () => {
    const dono = await entrar('dono@dev.local');
    const { token } = (await (
      await convidar(dono, { papel: 'jogador' })
    ).json()) as RespostaConvite;
    await env.DB.prepare('UPDATE convites SET expira_em = ? WHERE token_hash = ?')
      .bind(Date.now() - 1, await sha256(token))
      .run();
    const fora = await entrar('fora@dev.local');
    expect(
      (await api(`/api/convites/${token}/aceitar`, { cookie: fora, metodo: 'POST' })).status,
    ).toBe(404);
  });

  it('membro que aceita convite mantém o papel (o convite não rebaixa)', async () => {
    const dono = await entrar('dono@dev.local');
    const { token } = (await (
      await convidar(dono, { papel: 'jogador' })
    ).json()) as RespostaConvite;
    const mestre = await entrar('mestre@dev.local');
    const r = await api(`/api/convites/${token}/aceitar`, { cookie: mestre, metodo: 'POST' });
    expect(await r.json()).toMatchObject({ papel: 'mestre' });
    const usos = await env.DB.prepare('SELECT usos FROM convites WHERE token_hash = ?')
      .bind(await sha256(token))
      .first<{ usos: number }>();
    expect(usos!.usos).toBe(0);
  });

  it('mestre convida jogador, mas não mestre; jogador não convida', async () => {
    const mestre = await entrar('mestre@dev.local');
    expect((await convidar(mestre, { papel: 'jogador' })).status).toBe(201);
    expect((await convidar(mestre, { papel: 'mestre' })).status).toBe(403);
    const jogador = await entrar('jogador@dev.local');
    expect((await convidar(jogador, { papel: 'jogador' })).status).toBe(403);
  });

  it('valida papel, usos e validade', async () => {
    const dono = await entrar('dono@dev.local');
    expect((await convidar(dono, { papel: 'dono' })).status).toBe(400);
    expect((await convidar(dono, { papel: 'jogador', usosMax: 0 })).status).toBe(400);
    expect((await convidar(dono, { papel: 'jogador', dias: 31 })).status).toBe(400);
    expect((await convidar(dono, { papel: 'jogador', dias: 1.5 })).status).toBe(400);
  });

  it('token com formato inválido dá 404 sem ir ao banco', async () => {
    const fora = await entrar('fora@dev.local');
    expect((await api('/api/convites/abc', { cookie: fora })).status).toBe(404);
  });
});
