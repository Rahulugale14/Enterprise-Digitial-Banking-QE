import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const banned = (patterns, message) => ({ 'no-restricted-imports': ['error', { patterns: patterns.map((group) => ({ group: [group], message })) }] });

export default tseslint.config(
  { ignores: ['node_modules/**', 'reports/**', 'artifacts/**', '.auth/**', 'blob-report/**', 'playwright-report/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: { allowDefaultProject: ['eslint.config.mjs'] }, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',            // un-awaited Playwright calls are the #1 source of flaky tests
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'off',              // JSON bodies are validated by Zod at the boundary
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      'no-empty-pattern': 'off',
      '@typescript-eslint/no-empty-object-pattern': 'off',           // Playwright fixtures require `{}` first argument
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/restrict-template-expressions': 'off',
      'no-restricted-syntax': ['error',
        { selector: "CallExpression[callee.property.name='waitForTimeout']", message: 'No fixed sleeps in tests: wait on a condition (expect/poll/eventually).' },
        { selector: "CallExpression[callee.object.name='test'][callee.property.name='only']", message: 'test.only must not be committed.' },
        { selector: "CallExpression[callee.object.object.name='test'][callee.object.property.name='describe'][callee.property.name='only']", message: 'describe.only must not be committed.' }],
    },
  },
  // ---- architectural layering (dependency direction: tests -> fixtures -> workflows -> pages/api/db) ----
  { files: ['tests/**/*.ts'], rules: banned(['**/pages/*', '**/api/clients/*', '**/database/drivers/*', '**/components'], 'Tests talk to fixtures and workflows, never to page internals, raw clients or DB drivers.') },
  { files: ['pages/**/*.ts', 'components/**/*.ts'], rules: banned(['**/api/**', '**/database/**', '**/tests/**'], 'Page and component objects must not reach into API, DB or tests.') },
  { files: ['database/**/*.ts'], rules: banned(['**/pages/**', '**/components/**', '**/tests/**'], 'The data layer must stay UI-agnostic.') },
  { files: ['api/**/*.ts'], rules: banned(['**/pages/**', '**/components/**', '**/database/**', '**/tests/**'], 'The API layer must stay UI- and DB-agnostic.') },
  { files: ['scripts/**/*.ts'], rules: { 'no-console': 'off' } },
);
