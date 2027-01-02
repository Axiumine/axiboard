// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'ios/*', 'android/*', 'modules/*/android/build/*', 'desktop/out/*', 'desktop/licenses/*', 'desktop/node_modules/*', '**/*.generated.*'],
  },
  {
    // The scripts, the plugins and their tests run in Node, as CommonJS.
    files: ['**/*.{js,cjs}'],
    languageOptions: { globals: { __dirname: 'readonly' } },
  },
  {
    files: ['**/__tests__/**/*.js'],
    languageOptions: { globals: { afterAll: 'readonly', afterEach: 'readonly', beforeAll: 'readonly', beforeEach: 'readonly', describe: 'readonly', expect: 'readonly', it: 'readonly', jest: 'readonly', test: 'readonly' } },
  },
  {
    // Takes a package that is installed by hand when the icons are drawn, and that no build needs.
    files: ['scripts/make-icons.mjs'],
    rules: { 'import/no-unresolved': 'off' },
  },
  {
    // 'desktop-editor/…' is found by the build of the page (scripts/editor-page/desktop-parts.mjs).
    files: ['scripts/editor-page/**/*.ts'],
    rules: { 'import/no-unresolved': ['error', { ignore: ['^desktop-editor/'] }] },
  },
  {
    // Goes in the terminal's page as it is written, which takes ES5 (its first comment says why).
    files: ['scripts/terminal-replies.ts'],
    rules: { 'no-var': 'off' },
  },
  {
    // Widths come from src/layout: on a Surface Duo the app has one screen, not the window.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/layout/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react-native',
              importNames: ['useWindowDimensions', 'Dimensions'],
              message: 'Read widths with the hooks in @/layout/size (useAreaWidth, useWorkspaceWidth, useLayoutClass): on a Surface Duo the app has one screen, not the window.',
            },
          ],
        },
      ],
    },
  },
  {
    // On a Surface Duo the screen in front is the right one: router.setParams would change it from the left screen too.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'router',
          property: 'setParams',
          message: "Use the screen's own useNavigation().setParams: router.setParams changes the screen in front, which on a Surface Duo is the right screen even when the left one asks.",
        },
      ],
    },
  },
  {
    // Two ways to undo a `flex: 1` of another style of the same element, each wrong on one side: `flexBasis: 'auto'`
    // over it has no width (or height) on a phone, `flex: 0` has none on a computer.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "Property[key.name='flexBasis'][value.value='auto'], Property[key.name='flex'][value.value=0]",
          message: 'Over a `flex: 1` this is a size of nothing on a phone or on a computer. Give the element no `flex` at all, and the `flex: 1` a style of its own.',
        },
      ],
    },
  },
]);
