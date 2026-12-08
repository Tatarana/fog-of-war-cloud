import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', '.wrangler/', 'node_modules/', 'worker-configuration.d.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/client/**', 'src/motor/**', 'tests/motor/**'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['scripts/**', '*.config.ts', 'eslint.config.js'],
    languageOptions: { globals: globals.node },
  },
);
