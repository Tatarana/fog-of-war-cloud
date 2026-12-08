/**
 * Espaço de trabalho do editor (fase 3): "neste navegador" (como na v1) ou uma campanha, cujos mapas ficam na
 * nuvem e num cache local que funciona sem rede.
 */
import type { RespostaEu } from '../../shared/api';
import { BANCO_LOCAL, bancoDaCampanha, usarBanco } from './armazenamento';
import { lista } from './dom';
import { definirEspacoDeCampanha, recarregarEspaco } from './mapas';
import { ativarNuvem, desativarNuvem } from './nuvem';
import { sugerirCampanha } from './transmissao';

const CHAVE = 'nevoa-espaco';
export const LOCAL = 'local';

/** Espaço salvo da última vez (vale antes da rede responder: o cache abre offline). */
export function espacoSalvo(): string {
  return localStorage.getItem(CHAVE) || LOCAL;
}

/** Escolhe o banco do espaço salvo antes de restaurar a sessão. */
export function prepararEspaco(): string {
  const e = espacoSalvo();
  usarBanco(e === LOCAL ? BANCO_LOCAL : bancoDaCampanha(e));
  definirEspacoDeCampanha(e !== LOCAL);
  return e;
}

async function trocar(e: string): Promise<void> {
  desativarNuvem();
  usarBanco(e === LOCAL ? BANCO_LOCAL : bancoDaCampanha(e));
  definirEspacoDeCampanha(e !== LOCAL);
  localStorage.setItem(CHAVE, e);
  await recarregarEspaco();
  if (e !== LOCAL) {
    sugerirCampanha(e);
    await ativarNuvem(e);
  }
}

/**
 * Preenche o seletor com as campanhas em que o usuário é dono ou mestre. `eu` = null quando não há login ou rede:
 * o espaço salvo continua aberto (cache) e sincroniza quando der.
 */
export async function ligarEspacos(eu: RespostaEu | null, atual: string): Promise<void> {
  const sel = lista('espaco');
  const minhas = eu?.campanhas.filter((c) => c.papel !== 'jogador') ?? [];
  for (const c of minhas) {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = `☁ ${c.nome}`;
    sel.append(o);
  }
  if (atual !== LOCAL && !minhas.some((c) => c.id === atual)) {
    if (eu) {
      // Logado, mas sem acesso a esta campanha (removido ou apagada): volta ao espaço local.
      await trocar(LOCAL);
      sel.value = LOCAL;
    } else {
      const o = document.createElement('option');
      o.value = atual;
      o.textContent = '☁ campanha (sem conexão)';
      sel.append(o);
      sel.value = atual;
      // Continua anotando as mudanças; elas sobem quando a rede (ou o login) voltar.
      await ativarNuvem(atual);
    }
  } else {
    sel.value = atual;
    if (atual !== LOCAL && eu) {
      sugerirCampanha(atual);
      await ativarNuvem(atual);
    }
  }
  sel.onchange = () => {
    sel.disabled = true;
    void trocar(sel.value).finally(() => (sel.disabled = false));
  };
}
