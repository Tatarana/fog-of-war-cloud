// Executa o Wrangler do projeto (node_modules) com os argumentos dados; encerra o processo se falhar.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const bin = join(import.meta.dirname, '..', 'node_modules', 'wrangler', 'bin', 'wrangler.js');

/** @param {string[]} args */
export function wrangler(args) {
  const r = spawnSync(process.execPath, [bin, ...args], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`\nFalhou: wrangler ${args.join(' ')}`);
    process.exit(r.status ?? 1);
  }
}
