// Carrega os dados FICTÍCIOS de desenvolvimento no D1 e no R2 locais (nunca remotos).
import { wrangler } from './wrangler.mjs';

wrangler(['d1', 'execute', 'DB', '--local', '--file', 'seeds/dev.sql']);
// A chave termina no sha256 do PNG (formato da fase 3); gere de novo com scripts/gerar-mapa-seed.mjs.
wrangler([
  'r2',
  'object',
  'put',
  'nevoa-arquivos/campanhas/c-cripta/mapas/m-salao/imagem/5376eb4122c95a268382920aa0c3b6d1d835aab60476e944cd24aa6553eb4b3a',
  '--file',
  'seeds/arquivos/salao.png',
  '--content-type',
  'image/png',
  '--local',
]);
console.log('\nSeed de desenvolvimento carregado (D1 + R2 locais).');
