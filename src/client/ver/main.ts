/**
 * Visão ao vivo do jogador (docs/arquitetura-cloud.md §2.3): o mesmo frame das TVs, só leitura, com zoom e
 * arrasto locais. Endereço: /ver.html?campanha=<id>. Dono e mestre também podem abrir (entram só assistindo).
 */
import type { RespostaEu } from '../../shared/api';
import { esperar, iniciarVisor } from './visor';

const campanha = new URLSearchParams(location.search).get('campanha');

async function iniciar(): Promise<void> {
  const r = await fetch('/api/eu').catch(() => null);
  if (!r || r.status === 401) {
    esperar('Entre na sua conta para ver o mapa. <a href="/conta.html">Entrar</a>');
    return;
  }
  const eu = (await r.json()) as RespostaEu;
  if (!campanha || !eu.campanhas.some((c) => c.id === campanha)) {
    esperar('Campanha não encontrada. <a href="/conta.html">Escolher campanha</a>');
    return;
  }
  const id = encodeURIComponent(campanha);
  iniciarVisor({
    caminhoWs: `/api/campanhas/${id}/ao-vivo?como=jogador`,
    urlImagem: (hash) => `/api/campanhas/${id}/imagens/${hash}`,
    aoRecusar: () => esperar('Você não faz mais parte desta campanha.'),
    acessoValido: async () => {
      const r = await fetch(`/api/campanhas/${id}`).catch(() => null);
      return r ? r.ok : null;
    },
  });
}

void iniciar();
