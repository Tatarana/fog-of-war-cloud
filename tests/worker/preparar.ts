import { applyD1Migrations, env } from 'cloudflare:test';

// Cada arquivo de teste começa com o banco local vazio e o esquema atual aplicado.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
