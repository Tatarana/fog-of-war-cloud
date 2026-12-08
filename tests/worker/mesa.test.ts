import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

async function conectar(mesa: string): Promise<WebSocket> {
  const resposta = await SELF.fetch(`https://teste/api/mesas/${mesa}/ws`, {
    headers: { Upgrade: 'websocket' },
  });
  expect(resposta.status).toBe(101);
  const ws = resposta.webSocket;
  if (!ws) throw new Error('Sem WebSocket na resposta.');
  ws.accept();
  return ws;
}

const proxima = (ws: WebSocket): Promise<string> =>
  new Promise((resolve) =>
    ws.addEventListener('message', (e) => resolve(String(e.data)), { once: true }),
  );

describe('sala ao vivo (Durable Object)', () => {
  it('repassa a mensagem de uma conexão para as outras', async () => {
    const mestre = await conectar('mesa-a');
    const tela = await conectar('mesa-a');

    const chegou = proxima(tela);
    mestre.send('frame-1');

    expect(await chegou).toBe('frame-1');
    mestre.close();
    tela.close();
  });

  it('reenvia a última mensagem para quem conecta depois', async () => {
    const mestre = await conectar('mesa-b');
    const outra = await conectar('mesa-b');
    const chegou = proxima(outra);
    mestre.send('frame-2');
    await chegou;

    const tardia = await conectar('mesa-b');
    expect(await proxima(tardia)).toBe('frame-2');
    for (const ws of [mestre, outra, tardia]) ws.close();
  });

  it('isola mesas diferentes', async () => {
    const a = await conectar('mesa-c');
    const b = await conectar('mesa-d');
    let vazou = false;
    b.addEventListener('message', () => (vazou = true));
    a.send('so-na-c');
    await new Promise((r) => setTimeout(r, 100));
    expect(vazou).toBe(false);
    a.close();
    b.close();
  });

  it('recusa id de mesa inválido', async () => {
    const resposta = await SELF.fetch('https://teste/api/mesas/%20x%20/ws', {
      headers: { Upgrade: 'websocket' },
    });
    expect(resposta.status).toBe(400);
  });
});
