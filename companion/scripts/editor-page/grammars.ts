// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Lezer grammars the editor page does not carry, each built apart by
// scripts/build-editor-html.mjs into src/editor/editor-languages.generated.ts
// and put in the page by the app when the page asks for it (languages.js).
// Plain data, with no imports: the build script reads it in Node.

/** The packages a grammar takes from the page instead of carrying its own copy (languages.js gives them). */
export const SHARED_MODULE_NAMES: string[] = [
  '@codemirror/state',
  '@codemirror/view',
  '@codemirror/language',
  '@codemirror/commands',
  '@codemirror/search',
  '@codemirror/autocomplete',
  '@lezer/common',
  '@lezer/highlight',
  '@lezer/lr',
  '@codemirror/lang-html',
  '@codemirror/lang-css',
  '@codemirror/lang-javascript',
  '@lezer/javascript',
  '@lezer/html',
  '@lezer/css',
];

/**
 * Each grammar script (its add-on is lang-<key>): the package, the function
 * it exports, and the languages it gives by the name page.js asks for, with
 * the arguments of the function.
 */
export const GRAMMARS: Record<string, { module: string; fn: string; languages: Record<string, string> }> = {
  php: { module: '@codemirror/lang-php', fn: 'php', languages: { php: '' } },
  sass: { module: '@codemirror/lang-sass', fn: 'sass', languages: { scss: '', sass: '{ indented: true }' } },
  less: { module: '@codemirror/lang-less', fn: 'less', languages: { less: '' } },
  vue: { module: '@codemirror/lang-vue', fn: 'vue', languages: { vue: '' } },
  svelte: { module: '@replit/codemirror-lang-svelte', fn: 'svelte', languages: { svelte: '' } },
  liquid: { module: '@codemirror/lang-liquid', fn: 'liquid', languages: { liquid: '' } },
  jinja: { module: '@codemirror/lang-jinja', fn: 'jinja', languages: { jinja: '' } },
  csharp: { module: '@replit/codemirror-lang-csharp', fn: 'csharp', languages: { csharp: '' } },
  ruby: { module: 'codemirror-lang-ruby', fn: 'ruby', languages: { ruby: '' } },
  elixir: { module: 'codemirror-lang-elixir', fn: 'elixir', languages: { elixir: '' } },
  hcl: { module: 'codemirror-lang-hcl', fn: 'hcl', languages: { hcl: '' } },
  zig: { module: 'codemirror-lang-zig', fn: 'zig', languages: { zig: '' } },
};

/** Vim's keys (vim.ts), a script apart too: most editors never ask for it. `:w` saves, as on the desktop (src/renderer/editor/addons/vim.ts). */
export const VIM_SOURCE = `import { vim, getCM, Vim } from '@replit/codemirror-vim';
Vim.defineEx('write', 'w', (cm) => cm.cm6 && cm.cm6.dom.dispatchEvent(new CustomEvent('cm-save', { bubbles: true })));
window.__axEditorAddons = window.__axEditorAddons || {};
window.__axEditorAddons.vim = { vim, getCM };
`;

/** The source of a grammar's script: it registers window.__axEditorAddons['lang-<key>']. */
export function grammarSource(key: string): string {
  const { module, fn, languages } = GRAMMARS[key];
  const table = Object.entries(languages)
    .map(([name, args]) => `  ${JSON.stringify(name)}: () => ${fn}(${args}),`)
    .join('\n');
  return `import { ${fn} } from ${JSON.stringify(module)};
const LANGUAGES = {
${table}
};
const made = new Map();
window.__axEditorAddons = window.__axEditorAddons || {};
window.__axEditorAddons[${JSON.stringify(`lang-${key}`)}] = {
  support(name) {
    if (!LANGUAGES[name]) return null;
    if (!made.has(name)) made.set(name, LANGUAGES[name]());
    return made.get(name);
  },
};
`;
}
