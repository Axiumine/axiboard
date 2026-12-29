// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ESLint of server/, with the strictness of the root's (eslint.config.mjs, which says what each set is for): the
// type-checked rules on TypeScript, sonarjs, security, no-unsanitized, the code caps, and the React hooks rules on
// every file of the interface. It has no suppression list: every finding fails.
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import noUnsanitized from 'eslint-plugin-no-unsanitized';
import reactHooks from 'eslint-plugin-react-hooks';
import security from 'eslint-plugin-security';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const TS = ['**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts'];
const JS = ['**/*.js', '**/*.mjs', '**/*.cjs'];

// The caps of scripts/check-code-caps.ts, for the editor.
const CAPS = {
  complexity: ['error', 10],
  'max-lines': ['error', { max: 500, skipBlankLines: false, skipComments: false }],
  'max-lines-per-function': ['error', { max: 50, skipBlankLines: false, skipComments: false, IIFEs: true }],
  'max-params': ['error', 4],
  'max-depth': ['error', 4],
};

export default defineConfig(
  // out/ is what scripts/pack.mjs writes: the folder it packs and the packages.
  { ignores: ['node_modules/**', 'dist/**', 'out/**', 'coverage/**', '**/*.generated.*'] },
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
      // Axiboard reads the paths and the keys its user picks: these two flag nearly every line that does.
      'security/detect-object-injection': 'off',
      'security/detect-non-literal-fs-filename': 'off',
      ...CAPS,
    },
  },
  {
    files: TS,
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: { parserOptions: { project: ['./tsconfig.json'], tsconfigRootDir: import.meta.dirname } },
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
    languageOptions: { sourceType: 'module', globals: { ...globals.node } },
  },
  {
    // What node:test's `test` answers is the runner's to wait for.
    files: ['test/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-floating-promises': ['error', { allowForKnownSafeCalls: [{ from: 'package', name: ['test', 'it', 'describe', 'suite'], package: 'node:test' }] }],
    },
  },
  { files: ['**/*.cjs'], languageOptions: { sourceType: 'commonjs' } },
  {
    files: ['src/**/*.{ts,tsx}', 'test/**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    // Tests, as the root's: a describe or test callback is as long as its cases, and fixtures name hosts and paths.
    files: ['test/**'],
    languageOptions: { globals: { ...globals.node } },
    rules: {
      'max-lines-per-function': 'off',
      'max-depth': 'off',
      complexity: 'off',
      'sonarjs/no-hardcoded-ip': 'off',
      'sonarjs/no-hardcoded-passwords': 'off',
      'sonarjs/publicly-writable-directories': 'off',
      'sonarjs/no-clear-text-protocols': 'off',
      'sonarjs/code-eval': 'off',
      'security/detect-non-literal-require': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
);
