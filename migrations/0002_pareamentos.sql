-- Pareamento de telas (docs/arquitetura-cloud.md §2.2).
-- A TV gera o próprio token e envia só o hash; o banco nunca vê o token em texto.
-- O código de 6 dígitos vale 10 minutos e some quando o mestre confirma a tela.

CREATE TABLE pareamentos (
  codigo      TEXT PRIMARY KEY CHECK (length(codigo) = 6),
  token_hash  TEXT NOT NULL UNIQUE,
  criado_em   INTEGER NOT NULL,
  expira_em   INTEGER NOT NULL
);
CREATE INDEX pareamentos_expira ON pareamentos (expira_em);
