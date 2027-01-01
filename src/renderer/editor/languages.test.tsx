// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The languages the editors know: a file's language by name or extension, the languages of Markdown code blocks (and
// the add-ons that load the late ones), the name kept in an editor's state, and code coloured outside an editor.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EditorState, StateEffect } from '@codemirror/state';
import { LanguageSupport } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import * as AppThemes from '../../../shared/src/app-themes';
import { fileLanguage } from '../../../shared/src/code-languages';
import { lspPlaces } from '../../../shared/src/lsp-places';

type LanguagesModule = typeof import('./languages');
/** The page's window, kept for the tests that stub the global one away. */
const page = window;

/** An extension a language makes: it is a LanguageSupport. */
function supportOf(extension: Extension): LanguageSupport {
  if (!(extension instanceof LanguageSupport)) throw new Error('the extension is not a LanguageSupport');
  return extension;
}

let languages: LanguagesModule;
let addons: typeof import('./addons');

beforeEach(async () => {
  vi.resetModules();
  addons = await import('./addons');
  languages = await import('./languages');
});
afterEach(() => {
  delete page.AppThemes;
});

const entry = (name: string) => {
  const found = languages.CODE_LANGUAGES.find((l) => l.name === name);
  if (!found) throw new Error(`no language ${name}`);
  return found;
};

describe('the language of a file', () => {
  test.each([
    ['main.js', 'JavaScript'],
    ['App.JSX', 'JSX'],
    ['a/b/c.ts', 'TypeScript'],
    ['x.tsx', 'TSX'],
    ['a.py', 'Python'],
    ['package.json', 'JSON'],
    ['index.html', 'HTML'],
    ['s.css', 'CSS'],
    ['lib.rs', 'Rust'],
    ['m.go', 'Go'],
    ['A.java', 'Java'],
    ['d.svg', 'XML'],
    ['c.yml', 'YAML'],
    ['q.sql', 'SQL'],
    ['h.hpp', 'C++'],
    ['i.php', 'PHP'],
    ['Gemfile', 'Ruby'],
    ['Rakefile', 'Ruby'],
    ['k.kt', 'Kotlin'],
    ['run.sh', 'Shell'],
    ['x.patch', 'Diff'],
    ['Cargo.toml', 'TOML'],
    ['Dockerfile', 'Dockerfile'],
    ['.env', 'Env'],
    ['prod.env', 'Env'],
    ['q.cypher', 'Cypher'],
    ['README.md', 'Markdown'],
    ['C:\\proj\\win.py', 'Python'],
  ])('%s opens in %s', (filename, name) => {
    expect(languages.languageEntry(filename)?.name).toBe(name);
    expect(languages.languageName(filename)).toBe(name);
  });

  test('an unknown file, no extension, or no name is no entry, and opens as Markdown', () => {
    for (const filename of ['notes.unknown', 'LICENSE', '', null, undefined]) {
      expect(languages.languageEntry(filename)).toBeNull();
      expect(languages.languageName(filename)).toBe('Markdown');
    }
  });

  test("getLanguageExt makes the file's language, Markdown for an unknown one", () => {
    const ts = supportOf(languages.getLanguageExt('a.ts'));
    expect(ts).toBeInstanceOf(LanguageSupport);
    expect(ts.language.name).toBe('typescript');
    const unknown = supportOf(languages.getLanguageExt('a.nothing'));
    expect(unknown.language.name).toBe('markdown');
    expect(supportOf(languages.getLanguageExt()).language.name).toBe('markdown');
  });

  test('languageByName makes the language called so, Markdown for no such name', () => {
    expect(supportOf(languages.languageByName('Python')).language.name).toBe('python');
    expect(supportOf(languages.languageByName('No such language')).language.name).toBe('markdown');
    expect(languages.LANGUAGE_NAMES).toEqual(languages.CODE_LANGUAGES.map((l) => l.name));
  });
});

describe('every language makes its support', () => {
  test('a language that is in the bundle is a LanguageSupport at once', () => {
    const eager = languages.CODE_LANGUAGES.filter((l) => !l.support.lazy);
    expect(eager.length).toBeGreaterThan(20);
    for (const language of eager) expect(language.support(), language.name).toBeInstanceOf(LanguageSupport);
  });

  test('a language of an add-on is plain text until the add-on is loaded', async () => {
    const lazy = languages.CODE_LANGUAGES.filter((l) => l.support.lazy);
    expect(lazy.map((l) => l.name)).toContain('Kotlin');
    for (const language of lazy) expect(language.support(), language.name).toEqual([]);
    await addons.loadAddon('languages');
    const kotlin = entry('Kotlin').support();
    expect(kotlin).toBeInstanceOf(LanguageSupport);
    expect(entry('Swift').support()).toBeInstanceOf(LanguageSupport);
  });

  test('the languages add-on has no support for a name it does not know', async () => {
    const loaded = await addons.loadAddon<{ support(name: string): unknown }>('languages');
    expect(loaded.support('noSuchLanguage')).toBeNull();
  });

  test('the add-on makes the support of a language once, and gives the same one again', async () => {
    const loaded = await addons.loadAddon<{ support(name: string): unknown }>('languages');
    const first = loaded.support('lua');
    expect(first).toBeInstanceOf(LanguageSupport);
    expect(loaded.support('lua')).toBe(first);
  });
});

describe('the languages of a Markdown code block', () => {
  test('one description per language, found by name or alias, loading its support', async () => {
    expect(languages.CODE_BLOCK_LANGUAGES).toHaveLength(languages.CODE_LANGUAGES.length);
    const ts = languages.CODE_BLOCK_LANGUAGES.find((d) => d.name === 'TypeScript');
    expect(ts?.alias).toContain('ts');
    const support = await ts?.load();
    expect(support?.language.name).toBe('typescript');
  });

  test('a late language waits for its add-on, and has its support after it', async () => {
    const kotlin = languages.CODE_BLOCK_LANGUAGES.find((d) => d.name === 'Kotlin');
    expect(addons.loadedAddon('languages')).toBeNull();
    const support = await kotlin?.load();
    expect(addons.loadedAddon('languages')).not.toBeNull();
    expect(support).toBeInstanceOf(LanguageSupport);
  });

  test('a grammar of its own loads its add-on', async () => {
    const zig = languages.CODE_BLOCK_LANGUAGES.find((d) => d.name === 'Zig');
    const support = await zig?.load();
    expect(addons.loadedAddon('lang-zig')).not.toBeNull();
    expect(support).toBeInstanceOf(LanguageSupport);
  });

  test('markdownSupport reads code blocks in these languages', () => {
    const support = languages.markdownSupport();
    expect(support.language.name).toBe('markdown');
    expect(support.language.parser.parse('```ts\nconst a = 1\n```').length).toBeGreaterThan(0);
  });
});

describe('the language name of an editor', () => {
  test('is Markdown until set, and follows the setLanguageName effect only', () => {
    const state = EditorState.create({ extensions: [languages.languageNameField] });
    expect(state.field(languages.languageNameField)).toBe('Markdown');
    const named = state.update({ effects: languages.setLanguageName.of('Python') }).state;
    expect(named.field(languages.languageNameField)).toBe('Python');
    const edited = EditorState.create({ doc: 'a', extensions: [languages.languageNameField] });
    const typed = named.update({ changes: { from: 0, insert: 'x' } }).state;
    expect(typed.field(languages.languageNameField)).toBe('Python');
    const other = named.update({ effects: StateEffect.define<number>().of(1) }).state;
    expect(other.field(languages.languageNameField)).toBe('Python');
    expect(edited.field(languages.languageNameField)).toBe('Markdown');
  });
});

describe('highlightCodeLines', () => {
  test("colours code a line at a time, as HTML with the editor's classes", () => {
    const lines = languages.highlightCodeLines('const a = 1;\nreturn "x";', 'a.js');
    expect(lines).toHaveLength(2);
    expect(lines?.[0]).toContain('<span class="');
    expect(lines?.[0]).toContain('const</span>');
    expect(lines?.[1]).toContain('return');
  });

  test('escapes the text of the code', () => {
    const lines = languages.highlightCodeLines('a < b && c > d', 'a.ts');
    const html = (lines ?? []).join('\n');
    expect(html).toContain('&lt;');
    expect(html).toContain('&amp;&amp;');
    expect(html).toContain('&gt;');
    expect(html).not.toMatch(/<(?!span|\/span)/);
  });

  test('is null for a file of no known language, and for a text that is too long', () => {
    expect(languages.highlightCodeLines('x = 1', 'notes.unknown')).toBeNull();
    expect(languages.highlightCodeLines('a'.repeat(512 * 1024 + 1), 'a.js')).toBeNull();
    expect(languages.highlightCodeLines(null, 'a.js')).toEqual(['']);
  });

  test('a piece of a file that starts inside a block comment is read as a comment', () => {
    const lines = languages.highlightCodeLines(' * the text of a comment\n */\nconst a = 1;', 'a.js');
    expect(lines?.[0]).toMatch(/<span class="[^"]+"> \* the text of a comment/);
    expect(lines).toHaveLength(3);
    const plain = languages.highlightCodeLines('x = 1\n * y', 'a.py');
    expect(plain).toHaveLength(2);
  });

  test('a language of an add-on stays plain until it is loaded, which the first ask does', async () => {
    const loads: Promise<boolean>[] = [];
    expect(languages.highlightCodeLines('fun main() = 1', 'a.kt', (load) => loads.push(load))).toBeNull();
    await expect(Promise.all(loads)).resolves.toEqual([true]);
    expect(addons.loadedAddon('languages')).not.toBeNull();
    expect(languages.highlightCodeLines('fun main() = 1', 'a.kt')?.[0]).toContain('<span');
  });

  test('an add-on that cannot be loaded is said in the console, and the code stays plain', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const page = globalThis.document;
    vi.stubGlobal('document', undefined);
    const loads: Promise<boolean>[] = [];
    expect(languages.highlightCodeLines('<?php echo 1;', 'a.php', (load) => loads.push(load))).toBeNull();
    vi.stubGlobal('document', page);
    await expect(Promise.all(loads)).resolves.toEqual([false]);
    expect(said).toHaveBeenCalled();
    said.mockRestore();
    vi.unstubAllGlobals();
  });

  test("makes a language once, and colours with the app theme's classes besides the editor's when one is set", () => {
    const first = languages.highlightCodeLines('const a = 1;', 'a.js');
    expect(first?.[0]).not.toContain('sbt-');
    page.AppThemes = AppThemes;
    const themed = languages.highlightCodeLines('const a = 1;', 'b.js');
    expect(themed?.[0]).toContain('sbt-');
  });
});

describe('what the editors share with the terminal', () => {
  test('a file has the name of its language, else Markdown', () => {
    expect([fileLanguage('a/b.ts'), fileLanguage('LICENSE')]).toEqual(['TypeScript', 'Markdown']);
  });

  test('a location whose range has no start names no place', () => {
    expect(lspPlaces({ uri: 'file:///a', range: {} }, (uri) => uri)).toEqual([]);
  });
});
