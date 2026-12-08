/**
 * Armazenamento local do editor (IndexedDB), no mesmo esquema de chaves da v1:
 * `meta` (ordem dos mapas, mapa atual, fotos dos jogadores), `m_<id>` (estado JSON),
 * `img_<id>`, `fog_<id>` e `seen_<id>` (imagem, névoa e memória).
 *
 * É o armazenamento da fase 1. Na fase 3 a fonte da verdade passa a ser o D1 + R2 e isto vira cache offline.
 * O banco tem nome próprio, separado do da v1.
 */
import type { EstadoMapa } from '../../motor';

const BANCO = 'nevoa-de-guerra-cloud';
const LOJA = 's';

export interface Meta {
  order: string[];
  current: string | null;
  tokens: (string | null)[];
}

export interface RegistroDeMapa extends EstadoMapa {
  id: string;
  name: string;
  v: 2;
}

let conexao: Promise<IDBDatabase> | null = null;

function abrir(): Promise<IDBDatabase> {
  conexao ??= new Promise((ok, falha) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(LOJA);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => {
      conexao = null;
      falha(r.error);
    };
  });
  return conexao;
}

export async function gravar(chave: string, valor: unknown): Promise<void> {
  const db = await abrir();
  return new Promise((ok, falha) => {
    const t = db.transaction(LOJA, 'readwrite');
    t.objectStore(LOJA).put(valor, chave);
    t.oncomplete = () => ok();
    t.onerror = () => falha(t.error);
  });
}

export async function ler<T>(chave: string): Promise<T | undefined> {
  const db = await abrir();
  return new Promise((ok, falha) => {
    const q = db.transaction(LOJA).objectStore(LOJA).get(chave);
    q.onsuccess = () => ok(q.result as T | undefined);
    q.onerror = () => falha(q.error);
  });
}

export async function apagar(chave: string): Promise<void> {
  const db = await abrir();
  return new Promise((ok, falha) => {
    const t = db.transaction(LOJA, 'readwrite');
    t.objectStore(LOJA).delete(chave);
    t.oncomplete = () => ok();
    t.onerror = () => falha(t.error);
  });
}

/** Pede ao navegador para não apagar os dados sozinho. */
export function pedirArmazenamentoPersistente(): void {
  try {
    void navigator.storage?.persist?.();
  } catch {
    /* navegador sem suporte */
  }
}
