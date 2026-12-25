import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

const engineOnly = {
  patterns: [
    {
      group: [
        'electron',
        'react',
        'react-dom',
        'node:*',
        '../main/*',
        '../renderer/*',
        '../shared/*',
      ],
      message: 'The engine must stay independent of Electron, React, Node and the rest of the app.',
    },
  ],
};

export default tseslint.config(
  { ignores: ['out', 'release', 'coverage', 'test-results', 'playwright-report'] },
  ...tseslint.configs.strict,
  ...tseslint.configs.stylistic,
  {
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/consistent-type-definitions': 'off',
      eqeqeq: 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['src/engine/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', engineOnly],
      'no-restricted-globals': ['error', 'window', 'document', 'process', 'require'],
    },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-imports': ['error', { patterns: ['electron', 'node:*'] }],
    },
  },
);
