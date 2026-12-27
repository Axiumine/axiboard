// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an editor gets from joining its session's client: Go to Definition, Rename Symbol and the server's formatting, against
// a fake server that answers the real LSPClient.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { indentUnit } from '@codemirror/language';
import { LSPPlugin } from '@codemirror/lsp-client';
import { installFakeServer } from '../lsp-fake.scenarios';
import type { FakeServer } from '../lsp-fake.scenarios';
import { instance } from '../../../../testing/must';

type Lsp = typeof import('./lsp');

const FILE = '/proj/a.ts';
const ALL = { definitionProvider: true, renameProvider: true, documentFormattingProvider: true, documentRangeFormattingProvider: true };
const range = (line: number, from: number, to: number) => ({ start: { line, character: from }, end: { line, character: to } });

let server: FakeServer;
let lsp: Lsp;
const views: EditorView[] = [];

async function start(capabilities: Record<string, unknown> = ALL): Promise<void> {
  server = installFakeServer(capabilities);
  vi.resetModules();
  lsp = await import('./lsp');
}

/** An editor that stands for the one a connection is made for. */
function stub(): EditorView {
  const view = new EditorView({ doc: '' });
  views.push(view);
  return view;
}

/** An editor joined to the client, once the server has answered initialize. */
async function joined(doc = 'let name = 1;', options: { readOnly?: boolean; extra?: Extension[]; cursor?: number } = {}) {
  const connection = lsp.connect(stub(), { sessionId: 's1', rootUri: 'file:///proj', languageId: 'typescript' }, { file: FILE, readOnly: options.readOnly ?? false });
  const host = document.createElement('div');
  document.body.append(host);
  const view = new EditorView({ doc, selection: { anchor: options.cursor ?? 5 }, extensions: [connection.extension, ...(options.extra ?? [])], parent: host });
  views.push(view);
  await server.seen('initialized');
  await vi.waitFor(() => expect(LSPPlugin.get(view)?.client.serverCapabilities).not.toBeNull());
  return { connection, view };
}

beforeEach(async () => {
  await start();
});
afterEach(async () => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  await new Promise((resolve) => setTimeout(resolve, 5));
  Reflect.deleteProperty(window, 'api');
});

describe('joining a client', () => {
  test('gives the extensions of the editor, with suggestions and signature help only when it can be edited', async () => {
    const editable = lsp.connect(stub(), { sessionId: 's1', rootUri: 'file:///proj', languageId: 'typescript' }, { file: FILE });
    const viewer = lsp.connect(stub(), { sessionId: 's1', rootUri: 'file:///proj', languageId: 'typescript' }, { file: FILE, readOnly: true });
    expect(editable.extension[2]).toHaveLength(2);
    expect(viewer.extension[2]).toEqual([]);
    editable.release();
    await joined();
    expect(server.sent.filter((message) => message.method === 'initialize')).toHaveLength(1);
  });

  test('reports what the server can rename, once it said so', async () => {
    const { connection } = await joined();
    expect(connection.canRename()).toBe(true);
  });

  test('cleans the HTML of a hover before it is shown', async () => {
    const { view } = await joined();
    server.responders['textDocument/hover'] = () => ({ contents: { kind: 'markdown', value: 'plain <img src=x onerror=alert(1)>' }, range: range(0, 4, 8) });
    const plugin = LSPPlugin.get(view);
    expect(plugin?.docToHTML({ kind: 'markdown', value: '**ok**<script>bad()</script>' })).toBe('<p><strong>ok</strong></p>\n');
    expect(plugin?.client.workspace.getFile(plugin.uri)?.getView()).toBe(view);
  });
});

describe('Go to Definition', () => {
  test('is the places the server answers with', async () => {
    const { connection, view } = await joined();
    server.responders['textDocument/definition'] = () => [{ uri: 'file:///proj/b.ts', range: range(3, 2, 5) }];
    expect(await connection.definitionAt(view)).toEqual([{ file: '/proj/b.ts', line: 3, character: 2 }]);
    expect(server.sent.find((message) => message.method === 'textDocument/definition')?.params).toMatchObject({ position: { line: 0, character: 5 } });
  });

  test('the usages, implementations and type are asked for the same way, the usages without the declaration', async () => {
    await start({ referencesProvider: true, implementationProvider: true, typeDefinitionProvider: true });
    const { connection, view } = await joined();
    for (const relation of ['references', 'implementation', 'typeDefinition'] as const) {
      server.responders[`textDocument/${relation}`] = () => [{ uri: 'file:///proj/b.ts', range: range(3, 2, 5) }];
      expect(await connection.placesAt(view, relation)).toEqual([{ file: '/proj/b.ts', line: 3, character: 2 }]);
    }
    const params = (method: string) => server.sent.find((message) => message.method === method)?.params;
    expect(params('textDocument/references')).toMatchObject({ context: { includeDeclaration: false } });
    expect(params('textDocument/implementation')).not.toHaveProperty('context');
  });

  test('is unknown for an editor that has no client, for a server that cannot say, and for one that fails', async () => {
    const { connection, view } = await joined();
    expect(await connection.definitionAt(new EditorView({ doc: '' }))).toBeNull();
    server.responders['textDocument/definition'] = () => {
      throw new Error('no');
    };
    expect(await connection.definitionAt(view)).toBeNull();

    await start({});
    const bare = await joined();
    expect(await bare.connection.definitionAt(bare.view)).toBeNull();
    expect(bare.connection.canRename()).toBe(false);
  });

  test('is unknown before the server has said what it can do', async () => {
    const connection = lsp.connect(stub(), { sessionId: 's1', rootUri: 'file:///proj', languageId: 'typescript' }, { file: FILE });
    const view = new EditorView({ doc: 'x', extensions: [connection.extension] });
    views.push(view);
    expect(connection.canRename()).toBe(false);
    expect(await connection.definitionAt(view)).toBeNull();
    expect(await connection.format(view)).toBe(false);
  });
});

describe('formatting', () => {
  test("puts the server's edits in the document, with the editor's tab size and indentation", async () => {
    const { connection, view } = await joined('let   a=1', { extra: [indentUnit.of('\t')] });
    server.responders['textDocument/formatting'] = () => [
      { range: range(0, 3, 6), newText: ' ' },
      { range: range(0, 7, 8), newText: ' = ' },
    ];
    expect(await connection.format(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('let a = 1');
    expect(server.sent.find((message) => message.method === 'textDocument/formatting')?.params).toMatchObject({ options: { insertSpaces: false } });
  });

  test('formats only a range when it is given one, with spaces when the editor indents with spaces', async () => {
    const { connection, view } = await joined('a  b\nc  d');
    server.responders['textDocument/rangeFormatting'] = () => [{ range: range(1, 1, 3), newText: ' ' }];
    expect(await connection.format(view, { from: 5, to: 9 })).toBe(true);
    expect(view.state.doc.toString()).toBe('a  b\nc d');
    const request = server.sent.find((message) => message.method === 'textDocument/rangeFormatting');
    expect(request?.params).toMatchObject({ range: range(1, 0, 4), options: { insertSpaces: true } });
  });

  test('says it cannot for an editor with no client or a server that does not format', async () => {
    const { connection, view } = await joined();
    expect(await connection.format(new EditorView({ doc: '' }))).toBe(false);
    await start({ documentFormattingProvider: true });
    const again = await joined();
    expect(await again.connection.format(again.view, { from: 0, to: 1 })).toBe(false);
    await start({ documentRangeFormattingProvider: true });
    const other = await joined();
    expect(await other.connection.format(other.view)).toBe(false);
    expect(await other.connection.format(other.view, null)).toBe(false);
    expect(view.state.doc.toString()).toBe('let name = 1;');
  });

  test('leaves the text alone when the server has nothing to change, or fails, or the text changed meanwhile', async () => {
    const { connection, view } = await joined('a  b', { cursor: 0 });
    server.responders['textDocument/formatting'] = () => null;
    expect(await connection.format(view)).toBe(true);
    server.responders['textDocument/formatting'] = () => [];
    expect(await connection.format(view)).toBe(true);
    server.responders['textDocument/formatting'] = () => {
      throw new Error('crashed');
    };
    expect(await connection.format(view)).toBe(true);
    server.responders['textDocument/formatting'] = () => [{ range: range(0, 1, 3), newText: ' ' }];
    const pending = connection.format(view);
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    expect(await pending).toBe(true);
    expect(view.state.doc.toString()).toBe('xa  b');
  });
});

describe('Rename Symbol', () => {
  /** Opens the rename box, types `name` and submits it. */
  async function rename(connection: Awaited<ReturnType<typeof joined>>['connection'], view: EditorView, name: string | null): Promise<void> {
    expect(connection.rename(view)).toBe(true);
    const form = view.dom.querySelector<HTMLFormElement>('.cm-lsp-rename-panel form');
    expect(form).not.toBeNull();
    expect(view.dom.querySelector<HTMLInputElement>('.cm-lsp-rename-panel input')?.value).toBe('name');
    if (name === null) {
      view.dom.querySelector<HTMLButtonElement>('.cm-dialog-close')?.click();
    } else {
      instance(form?.elements.namedItem('name'), HTMLInputElement).value = name;
      form?.dispatchEvent(new Event('submit', { cancelable: true }));
    }
    await vi.waitFor(() => expect(view.dom.querySelector('.cm-lsp-rename-panel')).toBeNull());
  }

  test('asks for the new name, and applies the edits the server answers with in the open files', async () => {
    const { connection, view } = await joined('let name = name + 1;');
    server.responders['textDocument/rename'] = () => ({
      changes: {
        'file:///proj/a.ts': [
          { range: range(0, 4, 8), newText: 'title' },
          { range: range(0, 11, 15), newText: 'title' },
        ],
      },
    });
    await rename(connection, view, ' title ');
    await vi.waitFor(() => expect(view.state.doc.toString()).toBe('let title = title + 1;'));
    expect(server.sent.find((message) => message.method === 'textDocument/rename')?.params).toMatchObject({ newName: 'title', position: { line: 0, character: 5 } });
    expect(server.api.lspApplyEdits).not.toHaveBeenCalled();
  });

  test('has the main process write the files that are not open, and says why when it cannot', async () => {
    const { connection, view } = await joined();
    server.responders['textDocument/rename'] = () => ({
      documentChanges: [{ textDocument: { uri: 'file:///proj/other.ts' }, edits: [{ range: range(0, 0, 1), newText: 'x' }] }],
    });
    await rename(connection, view, 'other');
    await vi.waitFor(() => expect(server.api.lspApplyEdits).toHaveBeenCalledTimes(1));
    expect(server.api.lspApplyEdits).toHaveBeenCalledWith({ '/proj/other.ts': expect.any(Array) as unknown }, { title: 'Rename to "other"' });
    server.api.lspApplyEdits.mockResolvedValueOnce({ error: 'locked' });
    await rename(connection, view, 'again');
    await vi.waitFor(() => expect(server.api.lspApplyEdits).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(view.dom.textContent).toContain('locked'));
  });

  test('says so when the server fails, and does nothing for an answer with no edit', async () => {
    const { connection, view } = await joined();
    server.responders['textDocument/rename'] = () => {
      throw new Error('cannot rename here');
    };
    await rename(connection, view, 'other');
    await vi.waitFor(() => expect(view.dom.textContent).toContain('cannot rename here'));
    server.responders['textDocument/rename'] = () => null;
    await rename(connection, view, 'other');
    await vi.waitFor(() => expect(server.sent.filter((message) => message.method === 'textDocument/rename')).toHaveLength(2));
    expect(server.api.lspApplyEdits).not.toHaveBeenCalled();
    expect(view.state.doc.toString()).toBe('let name = 1;');
  });

  test('does nothing when the box is closed, left empty or given the same name', async () => {
    const { connection, view } = await joined();
    await rename(connection, view, null);
    await rename(connection, view, '   ');
    await rename(connection, view, 'name');
    expect(server.methods()).not.toContain('textDocument/rename');
  });

  test('is not offered for an editor with no client, no word at the cursor, or a server that cannot', async () => {
    const { connection, view } = await joined();
    expect(connection.rename(new EditorView({ doc: 'name' }))).toBe(false);
    view.dispatch({ selection: { anchor: 9 } });
    expect(connection.rename(view)).toBe(false);

    await start({ definitionProvider: true });
    const without = await joined();
    expect(without.connection.rename(without.view)).toBe(false);
  });
});
