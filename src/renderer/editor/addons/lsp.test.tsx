// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The language-server client of the editor: file URIs, locations and edits, the one IPC listener of every session, the
// states of a session, and the app's workspace. The real LSPClient talks to a fake server standing where main stands.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EditorView } from '@codemirror/view';
import { LSPPlugin } from '@codemirror/lsp-client';
import { installFakeServer } from '../lsp-fake.scenarios';
import type { FakeServer } from '../lsp-fake.scenarios';
import { unchecked } from '../../../../testing/stand-in';
import { must } from '../../../../testing/must';

type Lsp = typeof import('./lsp');

/** A fresh copy of the module (its clients and listeners are module state). */
async function load(): Promise<Lsp> {
  vi.resetModules();
  return import('./lsp');
}

const session = (id = 's1', extra: Record<string, unknown> = {}) => ({ sessionId: id, rootUri: 'file:///proj', languageId: 'typescript', ...extra });

let server: FakeServer;
const views: EditorView[] = [];

beforeEach(() => {
  server = installFakeServer({ definitionProvider: true });
});
afterEach(async () => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  // What the clients still have to send (their closings, once the server answered) goes to this test's server.
  await new Promise((resolve) => setTimeout(resolve, 5));
  Reflect.deleteProperty(window, 'api');
});

/** An editor that stands for the one the connection is made for. */
function stub(): EditorView {
  const view = new EditorView({ doc: '' });
  views.push(view);
  return view;
}

interface JoinOptions {
  file?: string;
  doc?: string;
  session?: Record<string, unknown>;
  onState?: (state: unknown) => void;
}

/** An editor joined to the session's client, for a file. */
function joined(lsp: Lsp, { file = '/proj/a.ts', doc = 'let a = 1;', session: sessionExtra = {}, onState }: JoinOptions = {}) {
  const connection = lsp.connect(stub(), session('s1', sessionExtra), { file, onState: onState ?? null });
  const host = document.createElement('div');
  document.body.append(host);
  const view = new EditorView({ doc, extensions: connection.extension, parent: host });
  views.push(view);
  return { connection, view };
}

describe('file URIs', () => {
  test('are what Node writes for a path, with ? # ~ encoded and the drive letter of Windows kept', async () => {
    const lsp = await load();
    expect(lsp.fileUri('/home/a b/c#d?e~f.ts')).toBe('file:///home/a%20b/c%23d%3Fe%7Ef.ts');
    expect(lsp.fileUri('C:\\proj\\x.ts')).toBe('file:///C:/proj/x.ts');
    expect(lsp.fileUri("/a/@b:c+d,e;f=g$h&i!j'k(l)m*n")).toBe("file:///a/@b:c+d,e;f=g$h&i!j'k(l)m*n");
  });

  test('come back as the path, a Windows one with backslashes', async () => {
    const lsp = await load();
    expect(lsp.uriPath('file:///home/a%20b/c.ts')).toBe('/home/a b/c.ts');
    expect(lsp.uriPath('file:///C:/proj/x.ts')).toBe('C:\\proj\\x.ts');
    expect(lsp.uriPath(lsp.fileUri('/x/y~z#1.ts'))).toBe('/x/y~z#1.ts');
  });
});

describe('locations', () => {
  test('are the places a server answers with: one, many, a link, or none', async () => {
    const { locations } = await load();
    const at = (line: number, character: number) => ({ start: { line, character }, end: { line, character: character + 1 } });
    expect(locations(null)).toEqual([]);
    expect(locations(undefined)).toEqual([]);
    expect(locations({ uri: 'file:///a/b.ts', range: at(1, 2) })).toEqual([{ file: '/a/b.ts', line: 1, character: 2 }]);
    expect(locations([{ targetUri: 'file:///c.ts', targetRange: at(5, 0), targetSelectionRange: at(6, 3) }, { targetUri: 'file:///d.ts', targetRange: at(7, 1) }, { uri: 'file:///e.ts' }, { range: at(0, 0) }])).toEqual([
      { file: '/c.ts', line: 6, character: 3 },
      { file: '/d.ts', line: 7, character: 1 },
    ]);
  });
});

describe('editsByUri', () => {
  test('gathers the edits of a workspace edit by file, from changes and from documentChanges', async () => {
    const { editsByUri } = await load();
    const edit = (newText: string) => ({ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, newText });
    expect(editsByUri(null).size).toBe(0);
    expect(editsByUri(undefined).size).toBe(0);
    expect(editsByUri({}).size).toBe(0);
    const merged = editsByUri({
      changes: { 'file:///a.ts': [edit('x')], 'file:///empty.ts': [] },
      documentChanges: [{ textDocument: { uri: 'file:///a.ts' }, edits: [edit('y')] }, { textDocument: { uri: 'file:///b.ts' }, edits: [edit('z')] }, { textDocument: { uri: 'file:///c.ts' } }, { edits: [edit('lost')] }, null],
    });
    expect([...merged.keys()]).toEqual(['file:///a.ts', 'file:///b.ts']);
    expect(merged.get('file:///a.ts')?.map((e) => e.newText)).toEqual(['x', 'y']);
  });
});

describe('the sessions of the main process', () => {
  test('share one IPC listener, and each client hears only its own session', async () => {
    const lsp = await load();
    joined(lsp);
    const second = lsp.connect(stub(), session('s2'), { file: '/proj/b.ts' });
    expect(second.canRename()).toBe(false);
    expect(server.api.onLspMessage).toHaveBeenCalledTimes(1);
    expect(server.api.onLspState).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(server.sent.filter((m) => m.method === 'initialize')).toHaveLength(2));
    server.push('unknown-session', { method: 'window/logMessage', params: {} });
    expect(server.api.lspSend).toHaveBeenCalledWith('s1', expect.stringContaining('"initialize"'));
    expect(server.api.lspSend).toHaveBeenCalledWith('s2', expect.stringContaining('"initialize"'));
  });

  test('give a client its state, told again at every change, until it lets go', async () => {
    const lsp = await load();
    const states: unknown[] = [];
    const { connection } = joined(lsp, { doc: 'x', session: { state: 'ready', message: 'up' }, onState: (state) => states.push(state) });
    expect(states).toEqual([{ state: 'ready', message: 'up' }]);
    server.state('s1', { state: 'busy', message: 'indexing' });
    server.state('nobody', { state: 'ready' });
    expect(states).toEqual([
      { state: 'ready', message: 'up' },
      { state: 'busy', message: 'indexing' },
    ]);
    connection.release();
    server.state('s1', { state: 'ready' });
    expect(states).toHaveLength(2);
  });

  test("make a client wait for an answer as long as the session says, else the client's three seconds", async () => {
    const waits = (view: EditorView): unknown => Reflect.get(must(LSPPlugin.get(view), 'the plugin of the server').client, 'timeout');
    expect(waits(joined(await load(), { session: { timeout: 15000 } }).view)).toBe(15000);
    expect(waits(joined(await load()).view)).toBe(3000);
  });

  test('start in "starting" when the session says nothing of its state', async () => {
    const lsp = await load();
    const states: unknown[] = [];
    joined(lsp, { doc: 'x', onState: (state) => states.push(state) });
    expect(states).toEqual([{ state: 'starting', message: '' }]);
  });

  test('introduce the client again to a server that restarted, and forget one that stopped', async () => {
    const lsp = await load();
    joined(lsp);
    await server.seen('initialize');
    const initializes = () => server.sent.filter((m) => m.method === 'initialize').length;
    expect(initializes()).toBe(1);
    server.state('s1', { state: 'restarted' });
    await vi.waitFor(() => expect(initializes()).toBe(2));
    server.state('s1', { state: 'stopped' });
    const again = lsp.connect(stub(), session('s1'), { file: '/proj/c.ts' });
    expect(again.canRename()).toBe(false);
    await vi.waitFor(() => expect(initializes()).toBe(3));
  });
});

describe("the app's workspace", () => {
  const workspaceOf = (lsp: Lsp, view: EditorView) => {
    const workspace = LSPPlugin.get(view)?.client.workspace;
    if (!(workspace instanceof lsp.AppWorkspace)) throw new Error('the client has no app workspace');
    return workspace;
  };

  test('finds a file by its URI, or by the path the URI stands for', async () => {
    const lsp = await load();
    const { view } = joined(lsp, { file: '/proj/a~b.ts' });
    const workspace = workspaceOf(lsp, view);
    expect(workspace.getFile(lsp.fileUri('/proj/a~b.ts'))?.view).toBe(view);
    expect(workspace.getFile('file:///proj/a~b.ts')?.view).toBe(view);
    expect(workspace.getFile('file:///proj/other.ts')).toBeNull();
    expect(workspace.getFile('not a uri')).toBeNull();
  });

  test('opens a file once, and closes it only for the editor that opened it', async () => {
    const lsp = await load();
    const { view } = joined(lsp);
    const workspace = workspaceOf(lsp, view);
    const uri = lsp.fileUri('/proj/a.ts');
    expect(workspace.files).toHaveLength(1);
    workspace.openFile(uri, 'typescript', view);
    expect(workspace.files).toHaveLength(1);
    workspace.closeFile('file:///nowhere.ts', view);
    workspace.closeFile(uri, stub());
    expect(workspace.files).toHaveLength(1);
    workspace.closeFile(uri, view);
    expect(workspace.files).toHaveLength(0);
    await vi.waitFor(() => expect(server.methods()).toContain('textDocument/didClose'));
    workspace.openFile(uri, 'typescript', view);
    workspace.closeFile(uri, unchecked<EditorView>(null));
    expect(workspace.files).toHaveLength(0);
  });

  test('counts the versions of each file from 0', async () => {
    const lsp = await load();
    const { view } = joined(lsp);
    const workspace = workspaceOf(lsp, view);
    expect(workspace.nextVersion('file:///x')).toBe(0);
    expect(workspace.nextVersion('file:///x')).toBe(1);
    expect(workspace.nextVersion('file:///y')).toBe(0);
  });

  test('hands the unsent changes of the files over once, with their versions', async () => {
    const lsp = await load();
    const { view } = joined(lsp, { doc: 'abc' });
    const workspace = workspaceOf(lsp, view);
    const file = workspace.files.at(0);
    expect(workspace.syncFiles()).toEqual([]);
    view.dispatch({ changes: { from: 3, insert: 'd' } });
    const changes = workspace.syncFiles();
    expect(changes).toHaveLength(1);
    expect(changes.at(0)?.file).toBe(file);
    expect(changes.at(0)?.prevDoc.toString()).toBe('abc');
    expect(file?.doc.toString()).toBe('abcd');
    expect(file?.version).toBe(1);
    expect(workspace.syncFiles()).toEqual([]);
    workspace.files.push({ uri: 'file:///bare.ts', languageId: '', version: 0, doc: view.state.doc, view: stub(), getView: () => null });
    expect(workspace.syncFiles()).toEqual([]);
  });

  test('reads a file nobody has open through the app, and gives the open one as it is', async () => {
    const lsp = await load();
    const { view } = joined(lsp);
    const workspace = workspaceOf(lsp, view);
    expect(await workspace.requestFile(lsp.fileUri('/proj/a.ts'))).toBe(workspace.files[0]);
    server.api.readFileForPanel.mockResolvedValueOnce({ ok: true, content: 'one\r\ntwo\nthree' });
    const read = await workspace.requestFile('file:///proj/other.ts');
    expect(server.api.readFileForPanel).toHaveBeenCalledWith('/proj/other.ts');
    expect(read?.doc.toString()).toBe('one\ntwo\nthree');
    expect(read?.getView()).toBeNull();
    server.api.readFileForPanel.mockResolvedValueOnce({ ok: false });
    expect(await workspace.requestFile('file:///proj/x.ts')).toBeNull();
    server.api.readFileForPanel.mockResolvedValueOnce({ ok: true, content: 5 });
    expect(await workspace.requestFile('file:///proj/y.ts')).toBeNull();
    server.api.readFileForPanel.mockResolvedValueOnce(null);
    expect(await workspace.requestFile('file:///proj/z.ts')).toBeNull();
    server.api.readFileForPanel.mockRejectedValueOnce(new Error('gone'));
    expect(await workspace.requestFile('file:///proj/w.ts')).toBeNull();
  });

  test('shows a file where the editor that jumps says, or nowhere', async () => {
    const lsp = await load();
    const { view, connection } = joined(lsp);
    const workspace = workspaceOf(lsp, view);
    expect(await workspace.displayFile(lsp.fileUri('/proj/a.ts'))).toBe(view);
    expect(await workspace.displayFile('file:///proj/other.ts')).toBeNull();
    const opener = vi.fn(() => Promise.resolve(view));
    connection.setOpener(opener);
    expect(await workspace.displayFile('file:///proj/other.ts')).toBe(view);
    expect(opener).toHaveBeenCalledWith('/proj/other.ts');
  });
});
