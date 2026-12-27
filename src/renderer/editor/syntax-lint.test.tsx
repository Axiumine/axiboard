// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The syntax check of JSON, YAML and dotenv files: the diagnostics of each reader, the linter an editor runs for the
// language it holds, and the check a file's tab asks for.
import { afterEach, describe, expect, test } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { forEachDiagnostic, forceLinting } from '@codemirror/lint';
import type { Diagnostic } from '@codemirror/lint';
import { ensureSyntaxTree } from '@codemirror/language';
import { yaml } from '@codemirror/lang-yaml';
import { languageNameField, setLanguageName } from './languages';
import { editorContext } from './prefs';
import type { EditorContext } from './prefs';
import { JSONC_FILE, jsonDiagnostics, syntaxCheck, syntaxLint, syntaxLintCompartment, yamlDiagnostics } from './syntax-lint';
import { nth } from '../../../testing/nth';
import { partly } from '../../../testing/stand-in';

let views: EditorView[] = [];
afterEach(() => {
  for (const view of views) view.destroy();
  views = [];
  document.body.innerHTML = '';
});

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

/** An editor holding `doc` as a file of `language`, with the syntax linter; its diagnostics once the linter ran. */
async function lintedBy(language: string, doc: string, context: EditorContext = {}): Promise<Diagnostic[]> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [languageNameField, editorContext.of(context), yaml(), syntaxLintCompartment.of(syntaxLint())] }),
    parent: host,
  });
  views.push(view);
  view.dispatch({ effects: setLanguageName.of(language) });
  forceLinting(view);
  await settle();
  const found: Diagnostic[] = [];
  forEachDiagnostic(view.state, (diagnostic) => found.push(diagnostic));
  return found;
}

type Reader = NonNullable<NonNullable<Parameters<typeof jsonDiagnostics>[1]>['parser']>;

describe('jsonDiagnostics', () => {
  test('nothing for valid JSON, empty text or no parser', () => {
    expect(jsonDiagnostics('{"a": [1, 2, {"b": null}]}')).toEqual([]);
    expect(jsonDiagnostics('   \n ')).toEqual([]);
    expect(jsonDiagnostics('{"a": }', { parser: null })).toEqual([]);
  });

  test("an error is a diagnostic with the parser's message in words, over the text it points at", () => {
    const text = '{"a": 1 "b": 2}';
    const found = jsonDiagnostics(text);
    expect(found.length).toBeGreaterThan(0);
    expect(found[0]).toMatchObject({ severity: 'error', source: 'JSON', message: 'Comma expected' });
    expect(text.slice(nth(found, 0).from, nth(found, 0).to).length).toBeGreaterThan(0);
  });

  test('comments and trailing commas are errors in JSON and fine in JSON with comments', () => {
    const text = '// note\n{"a": [1, 2,],}';
    expect(jsonDiagnostics(text).map((d) => d.message)).toEqual(expect.arrayContaining(['Invalid comment token', 'Value expected']));
    expect(jsonDiagnostics(text, { jsonc: true })).toEqual([]);
  });

  test('an error at the end of the text stays inside it', () => {
    const text = '{"a": [1, 2';
    for (const d of jsonDiagnostics(text)) {
      expect(d.from).toBeLessThanOrEqual(text.length);
      expect(d.to).toBeLessThanOrEqual(text.length);
      expect(d.to).toBeGreaterThanOrEqual(d.from);
    }
  });

  test('a parser without printParseErrorCode gives the error code as text', () => {
    const parser = partly<Reader>({
      parse: (_text: string, errors: { error: number; offset: number; length: number }[] = []) => {
        errors.push({ error: 4, offset: 99, length: 0 });
      },
    });
    const [only] = jsonDiagnostics('{ }', { parser });
    expect(only).toMatchObject({ from: 3, to: 3, message: '4', severity: 'error' });
  });
});

describe('JSONC_FILE', () => {
  test.each(['tsconfig.json', 'a/tsconfig.base.json', 'jsconfig.json', '.vscode/settings.json', 'x\\.vscode\\launch.json', '.devcontainer.json', 'devcontainer.json', 'a.jsonc', '.eslintrc.json', '.babelrc'])('%s allows comments', (file) => {
    expect(JSONC_FILE.test(file)).toBe(true);
  });
  test.each(['package.json', 'data.json', 'notes.txt', 'tsconfig.json.bak'])('%s does not', (file) => {
    expect(JSONC_FILE.test(file)).toBe(false);
  });
});

describe('yamlDiagnostics', () => {
  const diagnose = (doc: string) => {
    const state = EditorState.create({ doc, extensions: [yaml()] });
    // The whole tree, whatever the time a cold parser takes; a new state to have the language's state take it.
    if (!ensureSyntaxTree(state, state.doc.length, 5000)) throw new Error('the tree is not complete');
    return yamlDiagnostics(state.update({}).state);
  };

  test('nothing for valid YAML', () => {
    expect(diagnose('a: 1\nb:\n  - x\n  - y\n')).toEqual([]);
  });

  test('the parts the parser could not read are errors', () => {
    const found = diagnose('a: 1\nb: [1, 2\nc: 3\n');
    expect(found.length).toBeGreaterThan(0);
    for (const d of found) expect(d).toMatchObject({ severity: 'error', message: 'YAML syntax error', source: 'YAML' });
  });

  test('an error at the very end marks the last character that is not blank', () => {
    const doc = 'a: [1, 2  \n\n';
    const found = diagnose(doc);
    expect(found.length).toBeGreaterThan(0);
    for (const d of found) {
      expect(d.to).toBeLessThanOrEqual(doc.length);
      expect(doc.slice(d.from, d.to).trim()).not.toBe('');
    }
  });

  test('errors that touch are one diagnostic', () => {
    const found = diagnose('a: {x: 1\nb: [2\nc: ]]\n');
    for (let i = 1; i < found.length; i++) expect(nth(found, i).from).toBeGreaterThan(nth(found, i - 1).to);
  });
});

describe('the linter of an editor', () => {
  test('reads a JSON file strictly, and a JSON-with-comments file by its path', async () => {
    const text = '// c\n{"a": 1}';
    expect((await lintedBy('JSON', text, { file: '/p/data.json' })).map((d) => d.message)).toContain('Invalid comment token');
    expect(await lintedBy('JSON', text, { file: '/p/tsconfig.json' })).toEqual([]);
    expect(await lintedBy('JSON', text, { filename: '.vscode/settings.json' })).toEqual([]);
    expect((await lintedBy('JSON', text)).length).toBeGreaterThan(0);
  });

  test('reads YAML and dotenv files with their own readers', async () => {
    const yamlErrors = await lintedBy('YAML', 'a: [1, 2\nb: 3\n');
    expect(yamlErrors.length).toBeGreaterThan(0);
    expect(yamlErrors.every((d) => d.source === 'YAML')).toBe(true);
    const envErrors = await lintedBy('Env', 'GOOD=1\nnot a pair\n');
    expect(envErrors.map((d) => d.message)).toEqual(['Expected KEY=value']);
    expect(nth(envErrors, 0).source).toBe('Env');
  });

  test('says nothing for any other language', async () => {
    expect(await lintedBy('Markdown', '{"a": ')).toEqual([]);
    expect(await lintedBy('TypeScript', 'const = ;')).toEqual([]);
  });
});

describe('syntaxCheck', () => {
  test('is null for a file that has no check here', () => {
    expect(syntaxCheck('data.json', '{"a": ')).toBeNull();
    expect(syntaxCheck('notes.txt', 'x')).toBeNull();
  });

  test('counts the errors and warnings of a dotenv file, and says where the first error is', () => {
    const text = 'A=1\nA=2\nbroken line\nB\n';
    const check = syntaxCheck('.env', text);
    expect(check).toEqual({ errors: 1, warnings: 2, first: 'Line 3: Expected KEY=value' });
  });

  test('has no first error when the file is fine, and reads no text as empty', () => {
    expect(syntaxCheck('prod.env', 'A=1\nB=2\n')).toEqual({ errors: 0, warnings: 0, first: '' });
    expect(syntaxCheck('.env', null)).toEqual({ errors: 0, warnings: 0, first: '' });
    expect(syntaxCheck('.env', undefined)).toEqual({ errors: 0, warnings: 0, first: '' });
  });

  test('does not read a file of more than 1 MiB', () => {
    expect(syntaxCheck('.env', `A=${'x'.repeat(1024 * 1024)}`)).toBeNull();
  });
});
