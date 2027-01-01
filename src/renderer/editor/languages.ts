// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The languages the editors know: a file by its name or extension, a Markdown
// code block (```ts, ```bash …) by name or alias, and code coloured as the
// editors colour it outside an editor (a diff drawn as text).
import { LanguageDescription, LanguageSupport, StreamLanguage } from '@codemirror/language';
import type { StreamParser } from '@codemirror/language';
import { StateField, StateEffect, Compartment } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { rust } from '@codemirror/lang-rust';
import { go } from '@codemirror/lang-go';
import { java } from '@codemirror/lang-java';
import { xml } from '@codemirror/lang-xml';
import { yaml } from '@codemirror/lang-yaml';
import { sql } from '@codemirror/lang-sql';
import { cpp } from '@codemirror/lang-cpp';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { diff } from '@codemirror/legacy-modes/mode/diff';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
import { cypher } from '@codemirror/legacy-modes/mode/cypher';
import { loadAddon, loadedAddon } from './addons';
import type { LanguageAddonName } from './addons';
import { envMode } from './env';
import { draculaHighlightStyle } from '@ddietr/codemirror-themes/theme/dracula';
import { tokenClassHighlighter } from './theme';
import { highlightCode } from '@lezer/highlight';
import { StyleModule } from 'style-mod';
import { effectsOf } from './effects';
import { present } from '../../common/present';
import { LANGUAGE_DATA, findLanguage } from '../../../shared/src/code-languages';
import type { LanguageName } from '../../../shared/src/code-languages';

// ── Languages ────────────────────────────────────────────────────────
// The languages Axiboard highlights: a file by its name or extension, and
// a Markdown code block (```ts, ```bash …) by name or alias. Only these go in
// the bundle. @codemirror/language-data would bring every language CodeMirror
// has: its imports are lazy, but esbuild inlines them all into the IIFE.

// A LanguageSupport, not the bare Language: a Markdown code block reads its .language.
/** What colours a language: made when first needed; `lazy` ones (of an add-on, named by `addon`) give [] until it is loaded. */
interface LanguageFactory {
  (): Extension;
  lazy?: boolean;
  addon?: string;
}

/** One language the editors know: how a file or a code block finds it (shared/src/code-languages.ts), and its colours. */
interface CodeLanguage {
  name: string;
  alias?: string[];
  extensions: string[];
  filename?: Pick<RegExp, 'test'>;
  support: LanguageFactory;
}

const legacy =
  (mode: StreamParser<unknown>): LanguageFactory =>
  () =>
    new LanguageSupport(StreamLanguage.define(mode));
// A language of an add-on: plain text until the add-on is loaded; the editor
// loads it and colours the file then (lazyLanguage in core.mjs), a Markdown
// code block waits for it. `addon` is 'languages' for the legacy modes
// (editor/addons/languages.mjs), lang-<grammar> for a Lezer grammar of its own.
const later = (name: string, addon: LanguageAddonName = 'languages'): LanguageFactory =>
  Object.assign(
    (): Extension => {
      const loaded = loadedAddon(addon);
      return (loaded && loaded.support(name)) || [];
    },
    { lazy: true, addon },
  );
const grammar = (name: string, addon = name) => later(name, `lang-${addon}`);

// What colours each language of the shared table. A LanguageSupport for those in the bundle; the others are plain text
// until their add-on is loaded: the editor's language servers (lsp/servers.js) and a few more are in the languages
// add-on (editor/addons/languages.mjs), loaded the first time a file of one of them is shown: Lezer grammars, with the
// structure sticky scroll and Go to Symbol use, or legacy modes that only colour (there sticky scroll follows the
// indentation).
const SUPPORT: Record<LanguageName, LanguageFactory> = {
  JavaScript: () => javascript(),
  JSX: () => javascript({ jsx: true }),
  TypeScript: () => javascript({ typescript: true }),
  TSX: () => javascript({ jsx: true, typescript: true }),
  Python: () => python(),
  JSON: () => json(),
  HTML: () => html(),
  CSS: () => css(),
  Rust: () => rust(),
  Go: () => go(),
  Java: () => java(),
  XML: () => xml(),
  YAML: () => yaml(),
  SQL: () => sql(),
  'C++': () => cpp(),
  PHP: grammar('php'),
  'C#': grammar('csharp'),
  Ruby: grammar('ruby'),
  SCSS: grammar('scss', 'sass'),
  Sass: grammar('sass'),
  Less: grammar('less'),
  Vue: grammar('vue'),
  Svelte: grammar('svelte'),
  Liquid: grammar('liquid'),
  Jinja: grammar('jinja'),
  Elixir: grammar('elixir'),
  Terraform: grammar('hcl'),
  Zig: grammar('zig'),
  Kotlin: later('kotlin'),
  Scala: later('scala'),
  Dart: later('dart'),
  'Objective-C': later('objectiveC'),
  Lua: later('lua'),
  Swift: later('swift'),
  Haskell: later('haskell'),
  OCaml: later('oCaml'),
  'F#': later('fSharp'),
  PowerShell: later('powerShell'),
  Erlang: later('erlang'),
  Julia: later('julia'),
  R: later('r'),
  Groovy: later('groovy'),
  Perl: later('perl'),
  Shell: legacy(shell),
  Diff: legacy(diff),
  TOML: legacy(toml),
  Dockerfile: legacy(dockerFile),
  // A dotenv file's errors are found by syntax-lint.mjs.
  Env: legacy(envMode),
  Cypher: legacy(cypher),
  Markdown: () => markdownSupport(),
};

const CODE_LANGUAGES: CodeLanguage[] = LANGUAGE_DATA.map((data) => ({ ...data, support: SUPPORT[data.name] }));

/** What `support` makes, which colours once its add-on (if any) is loaded. */
function madeBy(support: LanguageFactory): LanguageSupport {
  return present(
    [support()].find((made): made is LanguageSupport => made instanceof LanguageSupport),
    'language support',
  );
}

/** The same languages for Markdown code blocks, which know them by name alone, each made when a block first needs it. */
const CODE_BLOCK_LANGUAGES = CODE_LANGUAGES.map(({ name, alias = [], support }) =>
  LanguageDescription.of({
    name,
    alias,
    load: async () => {
      if (support.addon) await loadAddon(support.addon);
      return madeBy(support);
    },
  }),
);

function markdownSupport(): LanguageSupport {
  return markdown({ base: markdownLanguage, codeLanguages: CODE_BLOCK_LANGUAGES });
}

// ── Language Detection ───────────────────────────────────────────────

/** The entry of CODE_LANGUAGES for a file, by its name, then its extension; null when it is none of them. */
function languageEntry(filename?: string | null): CodeLanguage | null {
  return findLanguage(CODE_LANGUAGES, filename);
}

/** The language of a file by its name, then its extension; Markdown when it is none of them. */
function getLanguageExt(filename?: string | null): Extension {
  const lang = languageEntry(filename);
  return lang ? lang.support() : markdownSupport();
}

// ── Code in the editor's colours, outside an editor ─────────────────
// A diff drawn as text (the Pull Requests view's, gitDiffLines in
// project-git-view.js) shows its code as the editors here do: the file's
// language parses it and Dracula's highlight style colours it, or the app
// theme when one is chosen (theme.mjs). A file of a language Axiboard does
// not know stays plain.

const highlightSupports = new Map<string, LanguageSupport>(); // language name → its LanguageSupport, made once
// The languages with /* */ comments: a piece of a file (a diff's hunk) that
// starts on a comment's " * " lines is read as if the comment opened before it.
const BLOCK_COMMENT_LANGUAGES = new Set(['JavaScript', 'JSX', 'TypeScript', 'TSX', 'CSS', 'Rust', 'Go', 'Java', 'C++', 'SQL']);
let draculaStyleMounted = false;
const MAX_HIGHLIGHT = 512 * 1024;

const escapeCode = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A diff's text as a string: nothing for null and undefined, an object as String() writes it. */
function written(code: unknown): string {
  const sent: unknown = code ?? '';
  return String(sent);
}

/** Whether the parser of `entry` is here. If its add-on is not loaded yet it is loaded for the next call, and `waits` gets the load. */
function parserReady({ support }: CodeLanguage, waits?: (load: Promise<boolean>) => void): boolean {
  const { addon } = support;
  if (!addon || loadedAddon(addon)) return true;
  const load = loadAddon(addon).then(
    () => true,
    (err: unknown) => {
      console.error(err);
      return false;
    },
  );
  waits?.(load);
  return false;
}

/** The LanguageSupport of `entry`, made once. */
function highlightSupport(entry: CodeLanguage): LanguageSupport {
  const support = highlightSupports.get(entry.name) ?? madeBy(entry.support);
  highlightSupports.set(entry.name, support);
  return support;
}

/** The highlight style's rules reach the page with an editor; without one yet, here. */
function mountDraculaStyle(): void {
  if (!draculaStyleMounted && draculaHighlightStyle.module && typeof document !== 'undefined') {
    StyleModule.mount(document, draculaHighlightStyle.module);
    draculaStyleMounted = true;
  }
}

/** Whether `text`, a piece of a file of `language`, begins inside a block comment. */
function startsInComment(language: string, text: string): boolean {
  const first = text.split('\n').find((line) => line.trim());
  return BLOCK_COMMENT_LANGUAGES.has(language) && !!first && /^\s*\*/.test(first);
}

/** `source` as parsed by `support`, one HTML string per line, each piece in its classes. */
function paintedLines(source: string, support: LanguageSupport): string[] {
  const lines = [''];
  // The editor's classes, and the ones an app theme colours (theme.mjs).
  const themed = tokenClassHighlighter();
  const styles = themed ? [draculaHighlightStyle, themed] : draculaHighlightStyle;
  highlightCode(
    source,
    support.language.parser.parse(source),
    styles,
    (piece, classes) => {
      lines[lines.length - 1] = present(lines.at(-1), 'the line being written') + (classes ? `<span class="${classes}">${escapeCode(piece)}</span>` : escapeCode(piece));
    },
    () => lines.push(''),
  );
  return lines;
}

/**
 * `code` as HTML, one string per line, in the editor's colours for a file
 * named `filename`; null when the language is not one Axiboard highlights
 * (or the text is too long to parse here). `code` may be a piece of a file.
 * A language whose add-on is not loaded yet is null too: `waits` then gets the
 * load, true once the same call would colour.
 */
function highlightCodeLines(code: unknown, filename?: string | null, waits?: (load: Promise<boolean>) => void): string[] | null {
  const entry = languageEntry(filename);
  const text = written(code);
  if (!entry || text.length > MAX_HIGHLIGHT) return null;
  // A language of an add-on not loaded yet has no parser: plain this time, loaded for the next.
  if (!parserReady(entry, waits)) return null;
  const support = highlightSupport(entry);
  mountDraculaStyle();
  const inComment = startsInComment(entry.name, text);
  const lines = paintedLines(inComment ? `/*\n${text}` : text, support);
  if (inComment) lines.shift();
  return lines;
}

/** The names of the languages, for choosing one by hand (the status bar). */
const LANGUAGE_NAMES = CODE_LANGUAGES.map((l) => l.name);

/** The language called `name` (as in LANGUAGE_NAMES), Markdown when there is none. */
function languageByName(name: string): Extension {
  const lang = CODE_LANGUAGES.find((l) => l.name === name);
  return lang ? lang.support() : markdownSupport();
}

/** The name of the language a file opens in: Markdown for one Axiboard does not know. */
function languageName(filename?: string | null): string {
  const lang = languageEntry(filename);
  return lang ? lang.name : 'Markdown';
}

const setLanguageName = StateEffect.define<string>();

/** The language support of an editor, changed by hand from the status bar. */
const languageCompartment = new Compartment();

/** The name of the language the editor's text is in (as in LANGUAGE_NAMES): for the status bar and Go to Symbol. */
const languageNameField = StateField.define<string>({
  create() {
    return 'Markdown';
  },
  update(value, tr) {
    for (const e of effectsOf(tr)) if (e.is(setLanguageName)) return e.value;
    return value;
  },
});

export type { CodeLanguage, LanguageFactory };

export { setLanguageName, languageNameField, languageCompartment, CODE_LANGUAGES, CODE_BLOCK_LANGUAGES, LANGUAGE_NAMES, markdownSupport, languageEntry, getLanguageExt, highlightCodeLines, languageByName, languageName };
