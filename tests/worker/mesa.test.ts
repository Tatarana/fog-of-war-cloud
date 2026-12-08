import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Frame } from '../../src/shared/protocolo';
import { api, BASE, entrar, semear } from './ajuda';

beforeEach(semear);

/** Campanha nova por teste (a sala de cada campanha guarda estado entre os testes do arquivo). */
async function campanha(id: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO campanhas (id, nome, criado_em) VALUES (?, ?, 0)').bind(id, id),
    env.DB.prepare(
      `INSERT INTO membros (campanha_id, usuario_id, papel, criado_em) VALUES
        (?, 'u-dono', 'dono', 0), (?, 'u-mestre', 'mestre', 0), (?, 'u-jogador', 'jogador', 0)`,
    ).bind(id, id, id),
  ]);
}

interface Conexao {
  ws: WebSocket;
  proxima: () => Promise<unknown>;
  fechou: Promise<number>;
}

async function conectar(
  caminho: string,
  cookie?: string,
  origem: string | null = BASE,
): Promise<Response> {
  const headers: Record<string, string> = { Upgrade: 'websocket' };
  if (cookie) headers['Cookie'] = cookie;
  if (origem) headers['Origin'] = origem;
  return SELF.fetch(BASE + caminho, { headers });
}

async function abrir(caminho: string, cookie?: string): Promise<Conexao> {
  const r = await conectar(caminho, cookie);
  expect(r.status).toBe(101);
  const ws = r.webSocket!;
  const fila: unknown[] = [];
  const esperando: ((v: unknown) => void)[] = [];
  ws.addEventListener('message', (e) => {
    const v = JSON.parse(String(e.data)) as unknown;
    const f = esperando.shift();
    if (f) f(v);
    else fila.push(v);
  });
  const fechou = new Promise<number>((ok) => ws.addEventListener('close', (e) => ok(e.code)));
  ws.accept();
  return {
    ws,
    fechou,
    proxima: () =>
      fila.length ? Promise.resolve(fila.shift()) : new Promise((ok) => esperando.push(ok)),
  };
}

const HASH = 'a'.repeat(64);
const frame = (hash = HASH): Frame => ({
  mapa: { hash, largura: 100, altura: 80 },
  regiao: null,
  cobertura: 'data:image/png;base64,AAAA',
  escuridao: null,
  criaturas: [],
  criaturasPorCima: [],
  pins: [],
  jogadores: [],
});

/** Mensagem que só chega depois de tudo o que já foi enviado (o ping é respondido pela Cloudflare). */
const ate = async (c: Conexao, tipo: string): Promise<Record<string, unknown>> => {
  for (;;) {
    const m = (await c.proxima()) as Record<string, unknown>;
    if (m['tipo'] === tipo) return m;
  }
};

describe('sala de diagnóstico', () => {
  it('repassa mensagens no ambiente local', async () => {
    const a = await conectar('/api/mesas/diagnostico/ws');
    const b = await conectar('/api/mesas/diagnostico/ws');
    const wa = a.webSocket!;
    const wb = b.webSocket!;
    wa.accept();
    wb.accept();
    const chegou = new Promise((ok) =>
      wb.addEventListener('message', (e) => ok(e.data), { once: true }),
    );
    wa.send('oi');
    expect(await chegou).toBe('oi');
    wa.close();
    wb.close();
  });

  it('não existe fora do ambiente local', async () => {
    const r = await SELF.fetch('https://nevoa.exemplo.workers.dev/api/mesas/diagnostico/ws', {
      headers: { Upgrade: 'websocket' },
    });
    expect(r.status).toBe(404);
  });
});

describe('sala ao vivo', () => {
  it('exige login, ser membro e a própria origem', async () => {
    await campanha('s1');
    expect((await conectar('/api/campanhas/s1/ao-vivo')).status).toBe(401);
    const fora = await entrar('fora@dev.local');
    expect((await conectar('/api/campanhas/s1/ao-vivo', fora)).status).toBe(404);
    const jogador = await entrar('jogador@dev.local');
    expect((await conectar('/api/campanhas/s1/ao-vivo', jogador, null)).status).toBe(403);
    expect(
      (await conectar('/api/campanhas/s1/ao-vivo', jogador, 'https://mal.exemplo')).status,
    ).toBe(403);
  });

  it('o mestre publica e o jogador recebe; o mestre vê quem está conectado', async () => {
    await campanha('s2');
    const mestre = await abrir('/api/campanhas/s2/ao-vivo', await entrar('mestre@dev.local'));
    expect(await ate(mestre, 'presenca')).toEqual({
      tipo: 'presenca',
      telas: 0,
      jogadores: 0,
      mestres: 1,
    });
    const jogador = await abrir('/api/campanhas/s2/ao-vivo', await entrar('jogador@dev.local'));
    expect(await ate(mestre, 'presenca')).toMatchObject({ jogadores: 1 });

    mestre.ws.send(JSON.stringify({ tipo: 'frame', frame: frame() }));
    expect(await ate(jogador, 'frame')).toEqual({ tipo: 'frame', frame: frame() });

    jogador.ws.close();
    expect(await ate(mestre, 'presenca')).toMatchObject({ jogadores: 0 });
    mestre.ws.close();
  });

  it('mestre pode entrar só para assistir (?como=jogador)', async () => {
    await campanha('s10');
    const mestre = await abrir('/api/campanhas/s10/ao-vivo', await entrar('mestre@dev.local'));
    const tablet = await abrir(
      '/api/campanhas/s10/ao-vivo?como=jogador',
      await entrar('dono@dev.local'),
    );
    mestre.ws.send(JSON.stringify({ tipo: 'frame', frame: frame() }));
    expect(await ate(tablet, 'frame')).toMatchObject({ tipo: 'frame' });
    for (const c of [mestre, tablet]) c.ws.close();
  });

  it('o dono entra como mestre', async () => {
    await campanha('s3');
    const dono = await abrir('/api/campanhas/s3/ao-vivo', await entrar('dono@dev.local'));
    expect(await ate(dono, 'presenca')).toMatchObject({ mestres: 1 });
    dono.ws.close();
  });

  it('quem chega depois recebe as fotos e o último frame', async () => {
    await campanha('s4');
    const mestre = await abrir('/api/campanhas/s4/ao-vivo', await entrar('mestre@dev.local'));
    const foto = 'data:image/jpeg;base64,/9j/AAAA';
    mestre.ws.send(JSON.stringify({ tipo: 'fotos', fotos: { [HASH]: foto, invalida: foto } }));
    mestre.ws.send(JSON.stringify({ tipo: 'frame', frame: frame() }));
    // Espera a sala processar: uma conexão de jogador recebe o frame.
    const primeiro = await abrir('/api/campanhas/s4/ao-vivo', await entrar('jogador@dev.local'));
    const tardio = await abrir('/api/campanhas/s4/ao-vivo', await entrar('jogador@dev.local'));
    expect(await tardio.proxima()).toEqual({ tipo: 'fotos', fotos: { [HASH]: foto } });
    expect(await tardio.proxima()).toEqual({ tipo: 'frame', frame: frame() });
    for (const c of [mestre, primeiro, tardio]) c.ws.close();
  });

  it('pausa: quem assiste é avisado e quem chega depois não recebe frame velho', async () => {
    await campanha('s5');
    const mestre = await abrir('/api/campanhas/s5/ao-vivo', await entrar('mestre@dev.local'));
    const jogador = await abrir('/api/campanhas/s5/ao-vivo', await entrar('jogador@dev.local'));
    mestre.ws.send(JSON.stringify({ tipo: 'frame', frame: frame() }));
    await ate(jogador, 'frame');
    mestre.ws.send(JSON.stringify({ tipo: 'pausa' }));
    expect(await ate(jogador, 'pausa')).toEqual({ tipo: 'pausa' });
    expect(await env.MESA.getByName('s5').imagemPermitida(HASH)).toBe(false);
    for (const c of [mestre, jogador]) c.ws.close();
  });

  it('mensagens do jogador são ignoradas e quem insiste é desconectado', async () => {
    await campanha('s6');
    const mestre = await abrir('/api/campanhas/s6/ao-vivo', await entrar('mestre@dev.local'));
    const jogador = await abrir('/api/campanhas/s6/ao-vivo', await entrar('jogador@dev.local'));
    const outro = await abrir('/api/campanhas/s6/ao-vivo', await entrar('jogador@dev.local'));
    // Um "frame" vindo de jogador não chega a ninguém.
    jogador.ws.send(JSON.stringify({ tipo: 'frame', frame: frame() }));
    mestre.ws.send(JSON.stringify({ tipo: 'frame', frame: frame('b'.repeat(64)) }));
    expect(((await ate(outro, 'frame'))['frame'] as Frame).mapa.hash).toBe('b'.repeat(64));
    for (let i = 0; i < 25; i++) jogador.ws.send('x');
    expect(await jogador.fechou).toBe(1008);
    for (const c of [mestre, outro]) c.ws.close();
  });

  it('frame com hash de imagem inválido é descartado', async () => {
    await campanha('s7');
    const mestre = await abrir('/api/campanhas/s7/ao-vivo', await entrar('mestre@dev.local'));
    const jogador = await abrir('/api/campanhas/s7/ao-vivo', await entrar('jogador@dev.local'));
    mestre.ws.send(JSON.stringify({ tipo: 'frame', frame: frame('../segredo') }));
    mestre.ws.send(JSON.stringify({ tipo: 'frame', frame: frame() }));
    expect(((await ate(jogador, 'frame'))['frame'] as Frame).mapa.hash).toBe(HASH);
    for (const c of [mestre, jogador]) c.ws.close();
  });

  it('remover o membro derruba a conexão na hora', async () => {
    await campanha('s8');
    const jogador = await abrir('/api/campanhas/s8/ao-vivo', await entrar('jogador@dev.local'));
    const dono = await entrar('dono@dev.local');
    expect(
      (await api('/api/campanhas/s8/membros/u-jogador', { cookie: dono, metodo: 'DELETE' })).status,
    ).toBe(204);
    expect(await jogador.fechou).toBe(4003);
  });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

describe('imagem do mapa', () => {
  const enviar = (cookie: string, corpo: Uint8Array, tipo = 'image/png') =>
    SELF.fetch(`${BASE}/api/campanhas/s9/imagens`, {
      method: 'PUT',
      headers: { Cookie: cookie, Origin: BASE, 'Content-Type': tipo },
      body: corpo,
    });

  it('só o mestre envia, e o conteúdo precisa ser imagem de verdade', async () => {
    await campanha('s9').catch(() => undefined);
    expect((await enviar(await entrar('jogador@dev.local'), PNG)).status).toBe(403);
    const mestre = await entrar('mestre@dev.local');
    expect((await enviar(mestre, new TextEncoder().encode('<script>'), 'image/png')).status).toBe(
      415,
    );
    expect((await enviar(mestre, PNG, 'image/jpeg')).status).toBe(415);
    const r = await enviar(mestre, PNG);
    expect(r.status).toBe(201);
    expect((await r.json()) as { hash: string }).toEqual({
      hash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it('só baixa a imagem que está no frame atual', async () => {
    await campanha('s9').catch(() => undefined);
    const mestreCookie = await entrar('mestre@dev.local');
    const { hash } = (await (await enviar(mestreCookie, PNG)).json()) as { hash: string };
    const jogador = await entrar('jogador@dev.local');
    const baixar = () => api(`/api/campanhas/s9/imagens/${hash}`, { cookie: jogador });
    expect((await baixar()).status).toBe(404);

    const mestre = await abrir('/api/campanhas/s9/ao-vivo', mestreCookie);
    const tela = await abrir('/api/campanhas/s9/ao-vivo', jogador);
    mestre.ws.send(JSON.stringify({ tipo: 'frame', frame: frame(hash) }));
    await ate(tela, 'frame');
    const r = await baixar();
    expect(r.status).toBe(200);
    expect(r.headers.get('Content-Type')).toBe('image/png');
    expect(r.headers.get('Cache-Control')).toContain('private');
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(PNG);
    expect(
      (await api(`/api/campanhas/s9/imagens/${'c'.repeat(64)}`, { cookie: jogador })).status,
    ).toBe(404);
    expect(
      (await api(`/api/campanhas/s9/imagens/${hash}`, { cookie: await entrar('fora@dev.local') }))
        .status,
    ).toBe(404);
    for (const c of [mestre, tela]) c.ws.close();
  });
});
