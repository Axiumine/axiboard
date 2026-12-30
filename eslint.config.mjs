// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ESLint: the zero-findings lint gate (npm run lint, --max-warnings 0). docs/quality-gates.md says where it runs.
//
// - TypeScript gets typescript-eslint's strictTypeChecked, with the types of the tsconfig that holds each file.
// - JavaScript (the tests, the build scripts, the test helpers, the hooks at the root) gets the same rules
//   without type information: checkJs is off, so its types are mostly `any`.
// - sonarjs (bugs, code smells, cognitive complexity), no-unsanitized (DOM sinks: innerHTML, insertAdjacentHTML,
//   document.write) and security (minus the two rules that flag every path and every key a desktop app reads)
//   apply everywhere; react-hooks applies to the renderer.
// - complexity, max-lines, max-lines-per-function, max-params and max-depth mirror the code caps
//   (scripts/check-code-caps.ts) in the editor. The caps script stays the gate: ESLint has no class-size rule,
//   and a suppressed max-lines does not notice a file that grows.
//
// Findings that were in the code when this gate came are listed in eslint-suppressions.json (ESLint's bulk
// suppressions): they are tolerated, a new one fails, and a fixed one must be pruned
// (npx eslint --prune-suppressions), so the list only shrinks.
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import noUnsanitized from 'eslint-plugin-no-unsanitized';
import reactHooks from 'eslint-plugin-react-hooks';
import security from 'eslint-plugin-security';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const TS = ['**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts'];
const JS = ['**/*.js', '**/*.mjs', '**/*.cjs', '**/*.jsx'];
const TESTS = ['test/**', 'testing/**', '**/*.test.*', 'e2e/**'];

// The caps of scripts/check-code-caps.ts, for the editor.
const CAPS = {
  complexity: ['error', 10],
  'max-lines': ['error', { max: 500, skipBlankLines: false, skipComments: false }],
  'max-lines-per-function': ['error', { max: 50, skipBlankLines: false, skipComments: false, IIFEs: true }],
  'max-params': ['error', 4],
  'max-depth': ['error', 4],
};

export default defineConfig(
  {
    ignores: [
      'node_modules/**',
      'out/**',
      'dist/**',
      'build/**',
      'coverage/**',
      'reports/**',
      '.stryker-tmp/**',
      '.qodana/**',
      'playwright-report/**',
      'test-results/**',
      'testing/classic/**',
      'test/fixtures/**',
      'templates/**',
      // An app of its own, with its own ESLint (companion/eslint.config.js).
      'companion/**',
      // An app of its own too, on Node 26 (server/eslint.config.mjs).
      'server/**',
      'src/renderer/legacy/**',
      '**/*.generated.*',
    ],
  },
  { linterOptions: { reportUnusedDisableDirectives: 'error', reportUnusedInlineConfigs: 'error' } },
  js.configs.recommended,
  sonarjs.configs.recommended,
  // The plugin's recommended set only warns; this gate has no warnings.
  {
    plugins: { security },
    rules: Object.fromEntries(Object.entries(security.configs.recommended.rules).map(([rule, level]) => [rule, level === 'off' ? 'off' : 'error'])),
  },
  {
    plugins: { 'no-unsanitized': noUnsanitized },
    rules: {
      'no-unsanitized/method': 'error',
      'no-unsanitized/property': 'error',
      // A desktop app reads the paths and the keys its user picks: these two flag nearly every line that does.
      'security/detect-object-injection': 'off',
      'security/detect-non-literal-fs-filename': 'off',
      ...CAPS,
    },
  },
  {
    files: TS,
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        // The tsconfigs of each part (AGENTS.md, TypeScript). The project service only finds files named
        // tsconfig.json; most of the code is in the others. The renderer comes first: most changes are there.
        project: ['./tsconfig.renderer.json', './tsconfig.json', './tsconfig.common.json', './tsconfig.preload.json', './tsconfig.scripts.json', './shared/tsconfig.json', './e2e/tsconfig.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: TS,
    rules: {
      // A number or a boolean in a template literal reads as intended; objects, null and undefined still fail.
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true, allowBoolean: true }],
      // `() => setOpen(false)`: the shorthand arrow that returns a void call is how React handlers are written.
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
    },
  },
  {
    files: JS,
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  // The driver of the app hands functions to its page, which run there.
  { files: ['.claude/skills/run-desktop/driver.mjs'], languageOptions: { globals: { document: 'readonly' } } },
  { files: ['**/*.cjs', 'agent-guard.js', 'btw-hook.js'], languageOptions: { sourceType: 'commonjs' } },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    // Tests: a describe or test callback is as long as its cases (the caps script counts only the file cap
    // there), and fixtures name hosts, paths and fake secrets on purpose.
    files: TESTS,
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      'max-lines-per-function': 'off',
      'max-depth': 'off',
      complexity: 'off',
      'sonarjs/no-hardcoded-ip': 'off',
      'sonarjs/no-hardcoded-passwords': 'off',
      'sonarjs/publicly-writable-directories': 'off',
      'sonarjs/no-clear-text-protocols': 'off',
      // Tests evaluate the classic bundles in a vm context and load the module under test by its path.
      'sonarjs/code-eval': 'off',
      'security/detect-non-literal-require': 'off',
      // expect(api.method).toHaveBeenCalled() and the like.
      '@typescript-eslint/unbound-method': 'off',
    },
  },
);
