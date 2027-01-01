import globals from './integration/server/node_modules/globals/index.js';

export default [
  {
    ignores: [
      '**/node_modules/**', 'integration/web/vendor/**', 'docs/**',
      'apps/playedu/**', 'apps/surveyking/**', 'apps/kkfileview/**', 'apps/srs/**',
      'apps/livekit/**', 'apps/ragflow/**', 'apps/ruoyi-vue-pro/**', 'android/build/**',
    ],
  },
  {
    files: ['integration/server/src/**/*.js', 'integration/server/test/**/*.js', 'scripts/**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: { ...globals.node, crypto: 'off', fetch: 'readonly', AbortSignal: 'readonly', TextDecoder: 'readonly', TextEncoder: 'readonly' } },
    rules: { 'no-undef': 'error', 'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-const-assign': 'error' },
  },
  {
    files: ['apps/ai-engine/src/**/*.js', 'apps/ai-engine/test/**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node, crypto: 'off', fetch: 'readonly', AbortSignal: 'readonly', TextDecoder: 'readonly', TextEncoder: 'readonly' } },
    rules: { 'no-undef': 'error', 'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-const-assign': 'error' },
  },
  {
    files: ['integration/web/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.browser, ...globals.node, clients: 'readonly', importScripts: 'readonly' } },
    rules: { 'no-undef': 'error', 'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-const-assign': 'error' },
  },
];
