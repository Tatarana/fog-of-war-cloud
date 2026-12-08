declare namespace Cloudflare {
  interface Env {
    /** Migrations do D1, injetadas pelo vitest.config.ts e aplicadas em preparar.ts. */
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
