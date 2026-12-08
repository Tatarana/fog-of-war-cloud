import { DurableObject } from 'cloudflare:workers';
import { TAMANHO_MAX_MENSAGEM } from '../shared/limites';
import {
  HASH_VALIDO,
  PING,
  PONG,
  type MensagemDoMestre,
  type MensagemParaMestre,
  type PapelAoVivo,
} from '../shared/protocolo';

/**
 * Sala ao vivo de uma campanha (1 Durable Object por campanha), docs/arquitetura-cloud.md §2 e §5.3.
 *
 * Guarda só estado efêmero da sessão: o último frame, as fotos dos tokens e a imagem do mapa em uso
 * (a allowlist de download). Nunca guarda a campanha (decisão 4).
 *
 * - Só conexões de **mestre** publicam. Mensagens de jogadores e telas são ignoradas; quem insiste é desconectado.
 * - O Worker autentica antes e informa o papel pelos headers internos `X-Nevoa-*` (a sala só é acessível
 *   pelo binding do Worker).
 * - A sala "diagnostico" (ambiente local) só repassa mensagens, como na fase 0.
 */

export const HEADER_PAPEL = 'X-Nevoa-Papel';
export const HEADER_USUARIO = 'X-Nevoa-Usuario';
/** Tela pareada (id) ou 'link' (link aberto). */
export const HEADER_TELA = 'X-Nevoa-Tela';
/** Subprotocolo a devolver na resposta (as telas mandam o token no subprotocolo). */
export const HEADER_PROTOCOLO = 'X-Nevoa-Protocolo';

type Papel = PapelAoVivo | 'diagnostico';

interface Anexo {
  papel: Papel;
  usuarioId: string | null;
}

/** Máximo de mensagens ignoradas de quem só assiste, antes de desconectar. */
const MAX_IGNORADAS = 20;
/** Mestre: até 30 mensagens por segundo, com rajada de 60. */
const TAXA_MESTRE = 30;
const RAJADA_MESTRE = 60;
/** Fotos guardadas para quem conecta depois. */
const MAX_FOTOS = 40;
const TAMANHO_MAX_FOTO = 48 * 1024; // 40 × 48 KB cabe no limite de um valor do storage
const FOTO_VALIDA = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

const PAPEIS: readonly Papel[] = ['mestre', 'jogador', 'tela', 'diagnostico'];

export class Mesa extends DurableObject<Env> {
  private ultimaDiagnostico: string | ArrayBuffer | null = null;
  /** Por conexão (perde-se ao hibernar, o que só zera os contadores). */
  private readonly baldes = new WeakMap<
    WebSocket,
    { fichas: number; em: number; ignoradas: number }
  >();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket')
      return new Response('Esperado WebSocket.', { status: 426 });
    const papel = request.headers.get(HEADER_PAPEL) as Papel | null;
    if (!papel || !PAPEIS.includes(papel)) return new Response('Papel inválido.', { status: 400 });
    const usuarioId = request.headers.get(HEADER_USUARIO);

    const { 0: cliente, 1: servidor } = new WebSocketPair();
    const tags = [`papel:${papel}`];
    if (usuarioId) tags.push(`usuario:${usuarioId}`);
    const tela = request.headers.get(HEADER_TELA);
    if (papel === 'tela') {
      if (!tela) return new Response('Tela sem identificação.', { status: 400 });
      tags.push(tela === 'link' ? 'link' : `tela:${tela}`);
    }
    this.ctx.acceptWebSocket(servidor, tags);
    servidor.serializeAttachment({ papel, usuarioId } satisfies Anexo);

    if (papel === 'diagnostico') {
      if (this.ultimaDiagnostico !== null) servidor.send(this.ultimaDiagnostico);
    } else if (papel !== 'mestre') {
      // Quem chega recebe as fotos e o último frame, se houver.
      const [fotos, frame] = await Promise.all([
        this.ctx.storage.get<Record<string, string>>('fotos'),
        this.ctx.storage.get<string>('frame'),
      ]);
      if (fotos && Object.keys(fotos).length)
        servidor.send(JSON.stringify({ tipo: 'fotos', fotos }));
      if (frame) servidor.send(frame);
    }
    this.avisarPresenca();
    const protocolo = request.headers.get(HEADER_PROTOCOLO);
    return new Response(null, {
      status: 101,
      webSocket: cliente,
      ...(protocolo ? { headers: { 'Sec-WebSocket-Protocol': protocolo } } : {}),
    });
  }

  override async webSocketMessage(ws: WebSocket, mensagem: string | ArrayBuffer): Promise<void> {
    const tamanho = typeof mensagem === 'string' ? mensagem.length : mensagem.byteLength;
    if (tamanho > TAMANHO_MAX_MENSAGEM) {
      ws.close(1009, 'Mensagem grande demais.');
      return;
    }
    const { papel } = ws.deserializeAttachment() as Anexo;

    if (papel === 'diagnostico') {
      this.ultimaDiagnostico = mensagem;
      for (const outro of this.ctx.getWebSockets('papel:diagnostico'))
        if (outro !== ws) outro.send(mensagem);
      return;
    }

    const balde = this.balde(ws);
    if (papel !== 'mestre') {
      if (++balde.ignoradas > MAX_IGNORADAS) ws.close(1008, 'Esta conexão só recebe.');
      return;
    }
    if (!this.consumirFicha(balde)) return; // acima da taxa: descarta

    let m: MensagemDoMestre;
    try {
      m = JSON.parse(typeof mensagem === 'string' ? mensagem : new TextDecoder().decode(mensagem));
    } catch {
      return;
    }
    switch (m?.tipo) {
      case 'frame': {
        const hash = m.frame?.mapa?.hash;
        if (typeof hash !== 'string' || !HASH_VALIDO.test(hash)) return;
        const texto = JSON.stringify({ tipo: 'frame', frame: m.frame });
        await this.ctx.storage.put({ frame: texto, imagem: hash });
        this.paraQuemAssiste(texto);
        return;
      }
      case 'fotos': {
        const novas = Object.entries(m.fotos ?? {}).filter(
          ([h, d]) =>
            HASH_VALIDO.test(h) &&
            typeof d === 'string' &&
            d.length <= TAMANHO_MAX_FOTO &&
            FOTO_VALIDA.test(d),
        );
        if (!novas.length) return;
        const atuais = (await this.ctx.storage.get<Record<string, string>>('fotos')) ?? {};
        const todas = Object.entries({ ...atuais, ...Object.fromEntries(novas) }).slice(-MAX_FOTOS);
        await this.ctx.storage.put('fotos', Object.fromEntries(todas));
        this.paraQuemAssiste(JSON.stringify({ tipo: 'fotos', fotos: Object.fromEntries(novas) }));
        return;
      }
      case 'pausa':
        await this.ctx.storage.delete(['frame', 'imagem']);
        this.paraQuemAssiste(JSON.stringify({ tipo: 'pausa' }));
        return;
      default:
        return;
    }
  }

  override webSocketClose(): void {
    this.avisarPresenca();
  }

  override webSocketError(): void {
    this.avisarPresenca();
  }

  private paraQuemAssiste(texto: string): void {
    for (const ws of [
      ...this.ctx.getWebSockets('papel:jogador'),
      ...this.ctx.getWebSockets('papel:tela'),
    ])
      try {
        ws.send(texto);
      } catch {
        /* conexão fechando */
      }
  }

  private abertas(tag: string): WebSocket[] {
    return this.ctx.getWebSockets(tag).filter((w) => w.readyState === WebSocket.OPEN);
  }

  /** Conta quem está conectado e avisa os mestres. */
  private avisarPresenca(): void {
    const p: MensagemParaMestre = {
      tipo: 'presenca',
      telas: this.abertas('papel:tela').length,
      jogadores: this.abertas('papel:jogador').length,
      mestres: this.abertas('papel:mestre').length,
    };
    const texto = JSON.stringify(p);
    for (const ws of this.abertas('papel:mestre'))
      try {
        ws.send(texto);
      } catch {
        /* conexão fechando */
      }
  }

  private balde(ws: WebSocket): { fichas: number; em: number; ignoradas: number } {
    let b = this.baldes.get(ws);
    if (!b) {
      b = { fichas: RAJADA_MESTRE, em: Date.now(), ignoradas: 0 };
      this.baldes.set(ws, b);
    }
    return b;
  }

  private consumirFicha(b: { fichas: number; em: number }): boolean {
    const agora = Date.now();
    b.fichas = Math.min(RAJADA_MESTRE, b.fichas + ((agora - b.em) / 1000) * TAXA_MESTRE);
    b.em = agora;
    if (b.fichas < 1) return false;
    b.fichas -= 1;
    return true;
  }

  /* ---------- chamadas do Worker (RPC) ---------- */

  /** Quantas conexões estão abertas agora (diagnóstico e testes). */
  conexoes(): number {
    return this.ctx.getWebSockets().length;
  }

  /** A imagem está no frame atual? (allowlist de download, §5.4) */
  async imagemPermitida(hash: string): Promise<boolean> {
    return (await this.ctx.storage.get<string>('imagem')) === hash;
  }

  /** Derruba na hora a conexão de uma tela revogada. */
  desconectarTela(telaId: string): number {
    const lista = this.ctx.getWebSockets(`tela:${telaId}`);
    for (const ws of lista) ws.close(4003, 'Esta tela foi desconectada pelo mestre.');
    return lista.length;
  }

  /** Derruba quem entrou pelo link aberto (desligado ou trocado). */
  desconectarLink(): number {
    const lista = this.ctx.getWebSockets('link');
    for (const ws of lista) ws.close(4003, 'O link aberto foi desligado ou trocado.');
    return lista.length;
  }

  /** Derruba na hora as conexões de um usuário removido da campanha. */
  desconectarUsuario(usuarioId: string): number {
    const lista = this.ctx.getWebSockets(`usuario:${usuarioId}`);
    for (const ws of lista) ws.close(4003, 'Você não faz mais parte desta campanha.');
    return lista.length;
  }
}
