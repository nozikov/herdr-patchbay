import js from '@eslint/js';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import quality from './tools/quality/eslint-rules/index.mjs';
import { binOthers, EXCLUDED, VENDORED } from './tools/quality/lib/files.mjs';

const HERDR_HOST_GLOBALS = {
  console: 'readonly', fetch: 'readonly', process: 'readonly', window: 'readonly',
  localStorage: 'readonly', sessionStorage: 'readonly', URL: 'readonly', URLSearchParams: 'readonly',
  queueMicrotask: 'readonly', atob: 'readonly', btoa: 'readonly', performance: 'readonly',
  Buffer: 'readonly', crypto: 'readonly',
};

const BIN = ['mods/*/bin/?*'];
const NOT_NODE = binOthers(dirname(fileURLToPath(import.meta.url)));
const SOURCES = ['**/*.js', '**/*.mjs', ...BIN];
const CODE = ['mods/**/*.js', 'tools/**/*.mjs', 'scripts/*.mjs', ...BIN, 'eslint.config.js'];
const TESTS = ['test/**', '**/test/**'];
const NODE = ['tools/**', 'scripts/**', 'eslint.config.js', ...TESTS];

const LIB_BANNED = ['../ui/*', '../io.js', '../main.js', 'herdr', 'gpui-kit', 'gpui-base'];
const UI_BANNED = ['../io.js', '../main.js'];

const layer = (group, message) => ({
  'no-restricted-imports': ['error', { patterns: [{ group, message }] }],
});

export default [
  { ignores: [...EXCLUDED.map((dir) => `${dir}/**`), '**/fixtures/**', 'docs/**', '**/*.d.ts', ...NOT_NODE] },
  { ignores: VENDORED.map((dir) => `${dir}/**`) },
  {
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' },
  },
  { files: SOURCES, ...js.configs.recommended },
  {
    files: SOURCES,
    plugins: { sonarjs },
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: HERDR_HOST_GLOBALS },
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { ignoreRestSiblings: true, argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      'prefer-const': 'error',
      'no-var': 'error',
      'no-shadow': ['error', { allow: ['cx'] }],
      'no-param-reassign': ['error', { props: false }],
      'no-nested-ternary': 'error',
      'no-else-return': 'error',
      'consistent-return': 'error',
      'no-duplicate-imports': 'error',
      'no-useless-return': 'error',
      'no-useless-concat': 'error',
      'no-lonely-if': 'error',
      'object-shorthand': 'error',
      'prefer-template': 'error',
      curly: ['error', 'multi-line'],
      'default-param-last': 'error',
      'no-implicit-coercion': 'error',
      'sonarjs/no-identical-functions': 'error',
      'sonarjs/no-duplicate-string': ['error', { threshold: 3 }],
      'sonarjs/no-collapsible-if': 'error',
      'sonarjs/no-inverted-boolean-check': 'error',
      'sonarjs/prefer-immediate-return': 'error',
      'sonarjs/no-redundant-jump': 'error',
      'sonarjs/no-small-switch': 'error',
      'sonarjs/no-all-duplicated-branches': 'error',
      'sonarjs/no-identical-conditions': 'error',
    },
  },
  { files: NODE, languageOptions: { ecmaVersion: 'latest', globals: { ...globals.node } } },
  {
    files: BIN,
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: { ...globals.node } },
  },
  {
    files: CODE,
    rules: {
      'max-lines': ['error', { max: 300 }],
      'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
      complexity: ['error', 15],
      'max-depth': ['error', 4],
      'max-params': ['error', 5],
      'max-statements': ['error', 25],
      'max-nested-callbacks': ['error', 3],
      'sonarjs/cognitive-complexity': ['error', 15],
    },
  },
  {
    files: TESTS,
    rules: {
      'max-lines': ['error', { max: 600 }],
      'max-lines-per-function': 'off',
      complexity: 'off',
      'max-depth': 'off',
      'max-params': 'off',
      'max-statements': 'off',
      'max-nested-callbacks': 'off',
      'sonarjs/cognitive-complexity': 'off',
      'sonarjs/no-duplicate-string': 'off',
    },
  },
  { files: ['mods/patchbay/lib/locales/*.js'], rules: { 'max-lines': 'off' } },
  { files: ['mods/patchbay-chat/agent.js', 'mods/patchbay-chat/log.js'], rules: { 'no-control-regex': 'off' } },
  { files: ['mods/**/*.js', ...BIN], ignores: TESTS, plugins: { quality }, rules: { 'quality/no-raw-color': 'error' } },
  { files: ['mods/patchbay/lib/**'], rules: layer(LIB_BANNED, 'lib stays pure: no ui, io, main or host modules') },
  { files: ['mods/patchbay/ui/**'], rules: layer(UI_BANNED, 'ui draws only: no io or main') },
];
