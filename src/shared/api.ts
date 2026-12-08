/** Formatos da API HTTP, compartilhados entre o front e o Worker (docs/arquitetura-cloud.md §5). */

export type Papel = 'dono' | 'mestre' | 'jogador';

export interface Usuario {
  id: string;
  email: string;
  nome: string;
  avatarUrl: string | null;
}

export interface CampanhaResumo {
  id: string;
  nome: string;
  papel: Papel;
}

/** GET /api/eu */
export interface RespostaEu {
  usuario: Usuario;
  campanhas: CampanhaResumo[];
  /** E-mail em ADMIN_EMAILS: pode criar campanhas (e vira dono delas). */
  podeCriarCampanha: boolean;
}

/** GET /api/auth/dev: usuários do login de desenvolvimento (só no ambiente local). */
export interface UsuarioDev {
  email: string;
  nome: string;
}

export interface Membro {
  usuarioId: string;
  nome: string;
  email: string;
  papel: Papel;
  slotJogador: number | null;
}

/** POST /api/campanhas/:id/convites */
export interface PedidoConvite {
  papel: 'mestre' | 'jogador';
  /** Quantas pessoas podem usar o convite (1–20, padrão 1). */
  usosMax?: number;
  /** Validade em dias (1–30, padrão 7). */
  dias?: number;
}

export interface RespostaConvite {
  /** Mostrado uma única vez; o banco guarda só o hash. */
  token: string;
  expiraEm: number;
}

/** GET /api/convites/:token */
export interface InfoConvite {
  campanha: { id: string; nome: string };
  papel: 'mestre' | 'jogador';
  expiraEm: number;
  /** O usuário logado já é membro da campanha. */
  jaMembro: boolean;
}

export interface Erro {
  erro: string;
}
