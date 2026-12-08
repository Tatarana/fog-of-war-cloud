import { DurableObject } from 'cloudflare:workers';
import { TAMANHO_MAX_MENSAGEM } from '../shared/limites';

/**
 * Sala ao vivo de uma campanha (1 Durable Object por campanha).
 *
 * Guarda só estado efêmero: as conexões e a última mensagem, para reenviar a quem reconecta.
 * Nunca guarda dados da campanha (decisão 4).
 *
 * Fase 0: sala de diagnóstico, sem autenticação nem papéis. Repassa cada mensagem às outras conexões.
 * A fase 2 adiciona papéis (só o mestre publica), tokens de tela, link aberto e frames filtrados.
 */
export class Mesa extends DurableObject<Env> {
  private ultima: string | ArrayBuffer | null = null;

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Esperado WebSocket.', { status: 426 });
    }
    const { 0: cliente, 1: servidor } = new WebSocketPair();
    this.ctx.acceptWebSocket(servidor);
    if (this.ultima !== null) servidor.send(this.ultima);
    return new Response(null, { status: 101, webSocket: cliente });
  }

  override webSocketMessage(ws: WebSocket, mensagem: string | ArrayBuffer): void {
    const tamanho = typeof mensagem === 'string' ? mensagem.length : mensagem.byteLength;
    if (tamanho > TAMANHO_MAX_MENSAGEM) {
      ws.close(1009, 'Mensagem grande demais.');
      return;
    }
    this.ultima = mensagem;
    for (const outro of this.ctx.getWebSockets()) {
      if (outro !== ws) outro.send(mensagem);
    }
  }

  /** Quantas conexões estão abertas agora (usado pelo diagnóstico e pelos testes). */
  conexoes(): number {
    return this.ctx.getWebSockets().length;
  }
}
