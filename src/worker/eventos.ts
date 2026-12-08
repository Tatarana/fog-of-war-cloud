/** Auditoria (tabela `eventos`, docs/arquitetura-cloud.md §5.5). */

export interface Evento {
  campanhaId?: string | null;
  usuarioId?: string | null;
  tipo: string;
  detalhe?: Record<string, unknown>;
}

export const sqlEvento = (env: Env, e: Evento): D1PreparedStatement =>
  env.DB.prepare(
    'INSERT INTO eventos (id, campanha_id, usuario_id, tipo, detalhe_json, criado_em) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(
    crypto.randomUUID(),
    e.campanhaId ?? null,
    e.usuarioId ?? null,
    e.tipo,
    JSON.stringify(e.detalhe ?? {}),
    Date.now(),
  );

export async function registrarEvento(env: Env, e: Evento): Promise<void> {
  await sqlEvento(env, e).run();
}
