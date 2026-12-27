// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An editor's link to its language server: when it attaches, what the status says, who talks to the server when two
// editors show one file, and what the switch in the preferences does. The client add-on is a stand-in.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { LspOpenAnswer } from '../../common/ipc/types';
import { clearApi, setApi } from '../../../testing/editor/window-api';
import { nth } from '../../../testing/nth';
import { partly } from '../../../testing/stand-in';

type Hook = typeof import('./lsp-hook');
type Prefs = typeof import('./prefs');
type SyntaxLint = typeof import('./syntax-lint');
type Addons = typeof import('./addons');

const FILE = '/proj/src/a.ts';
const SESSION = { sessionId: 's1', rootUri: 'file:///proj', languageId: 'typescript', label: 'TypeScript' };

let hook: Hook;
let prefs: Prefs;
let lint: SyntaxLint;
let addons: Addons;
let views: EditorView[] = [];
let lspOpen: Mock<(file?: unknown) => Promise<LspOpenAnswer | null>>;

/** A stand-in for what the client add-on's connect gives back. */
function fakeConnection() {
  return { extension: [], release: vi.fn(), definitionAt: vi.fn(), rename: vi.fn(), format: vi.fn(), setOpener: vi.fn() };
}

/** The options connect is given: where onState reports. */
interface ConnectOptions {
  file: string;
  readOnly: boolean;
  onState(state: unknown): void;
}

/** A stand-in for the add-on's connect, that records what it is called with. */
const connecting = (connection = fakeConnection()) => vi.fn<(view: EditorView, session: unknown, options: ConnectOptions) => typeof connection>(() => connection);

const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

function open(context: Record<string, unknown> = { file: FILE }): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView({
    state: EditorState.create({
      doc: 'const a = 1;',
      extensions: [prefs.editorContext.of(context), hook.languageServerSupport(), lint.syntaxLintCompartment.of(lint.syntaxLint())],
    }),
    parent: host,
  });
  views.push(view);
  return view;
}

const status = (view: EditorView) => hook.languageServerOf(view)?.status;
const lintExtension = (view: EditorView) => lint.syntaxLintCompartment.get(view.state);

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  addons = await import('./addons');
  prefs = await import('./prefs');
  lint = await import('./syntax-lint');
  hook = await import('./lsp-hook');
  lspOpen = vi.fn(() => Promise.resolve({ ...SESSION }));
  setApi({ lspOpen });
});
afterEach(() => {
  for (const view of views) view.destroy();
  views = [];
  document.body.innerHTML = '';
  clearApi();
  vi.doUnmock('./addons');
  vi.restoreAllMocks();
});

describe('attaching to a server', () => {
  test("asks for the file's session, joins the client with it, and takes the server's diagnostics over the editor's own", async () => {
    const connection = fakeConnection();
    const connect = connecting(connection);
    addons.registerLoadedAddon('lsp', { connect });
    const view = open();
    expect(lintExtension(view)).not.toEqual([]);
    await settle();
    expect(lspOpen).toHaveBeenCalledWith(FILE);
    expect(connect).toHaveBeenCalledWith(view, SESSION, { file: FILE, readOnly: false, onState: expect.any(Function) as unknown });
    expect(status(view)).toEqual(SESSION);
    expect(lintExtension(view)).toEqual([]);
    expect(hook.languageServerOf(view)?.connection).toBe(connection);
    expect(hook.languageServerOf(view)?.context).toMatchObject({ file: FILE });
    // What the server says of itself goes to the status bar.
    const onState = nth(connect.mock.calls, 0)[2].onState;
    onState({ state: 'running', message: 'ready' });
    await settle();
    expect(status(view)).toEqual({ ...SESSION, state: 'running', message: 'ready' });
  });

  test('a read-only editor joins read-only', async () => {
    const connect = connecting();
    addons.registerLoadedAddon('lsp', { connect });
    open({ file: FILE, readOnly: true });
    await settle();
    expect(nth(connect.mock.calls, 0)[2]).toMatchObject({ readOnly: true });
  });

  test.each([
    ['no file on disk', {}],
    ['one side of a diff', { file: FILE, merge: true }],
    ['a small box', { file: FILE, compact: true }],
  ])('%s: no server is asked for', async (_name, context) => {
    open(context);
    await settle();
    expect(lspOpen).not.toHaveBeenCalled();
  });

  test('a window without the language server API asks for nothing', async () => {
    setApi({});
    open();
    await settle();
    expect(lspOpen).not.toHaveBeenCalled();
    clearApi();
    const view = open();
    await settle();
    expect(status(view)).toBeNull();
  });

  test('the switch off in the preferences: nothing to attach', async () => {
    localStorage.setItem('editorLanguageServers', 'false');
    open();
    await settle();
    expect(lspOpen).not.toHaveBeenCalled();
  });

  test('the same editor does not attach twice at once', async () => {
    addons.registerLoadedAddon('lsp', { connect: connecting() });
    const view = open();
    const server = hook.languageServerOf(view);
    await Promise.all([server?.retry(), server?.retry()]);
    await settle();
    await server?.retry();
    expect(lspOpen).toHaveBeenCalledTimes(1);
  });
});

describe('when there is no server to join', () => {
  test('a failed request says "error" with its message', async () => {
    lspOpen.mockRejectedValue(new Error('IPC closed'));
    const view = open();
    await settle();
    expect(status(view)).toEqual({ unavailable: 'error', error: 'IPC closed', state: 'error' });
  });

  test.each([null, { unavailable: 'no-server' }, { unavailable: 'outside-project' }, { unavailable: 'switched-off' }])('%j says nothing', async (answer) => {
    lspOpen.mockResolvedValue(answer);
    const view = open();
    await settle();
    expect(status(view)).toBeNull();
  });

  test('a server that is not installed is told to the status bar with its state', async () => {
    lspOpen.mockResolvedValue({ unavailable: 'not-installed', label: 'Go', install: 'go install' });
    const view = open();
    await settle();
    expect(status(view)).toEqual({ unavailable: 'not-installed', label: 'Go', install: 'go install', state: 'not-installed' });
  });

  test('the client that cannot be loaded says why, and the editor can try again', async () => {
    vi.resetModules();
    const failing = vi.fn(() => Promise.reject(new Error("Could not load the editor's lsp (no such add-on)")));
    vi.doMock('./addons', () => ({ loadAddon: failing, loadedAddon: () => null }));
    prefs = await import('./prefs');
    lint = await import('./syntax-lint');
    hook = await import('./lsp-hook');
    const view = open();
    await settle();
    expect(status(view)).toEqual({ ...SESSION, state: 'error', message: "Could not load the editor's lsp (no such add-on)" });
    expect(hook.languageServerOf(view)?.connection).toBeNull();
    await hook.languageServerOf(view)?.retry();
    expect(lspOpen).toHaveBeenCalledTimes(2);
  });
});

describe('an editor that is closed on the way', () => {
  test('while the session is asked for: nothing joins, and the file is free', async () => {
    const connect = connecting();
    addons.registerLoadedAddon('lsp', { connect });
    let answer: (session: LspOpenAnswer | null) => void = () => {};
    lspOpen.mockImplementationOnce(
      () =>
        new Promise<LspOpenAnswer | null>((resolve) => {
          answer = resolve;
        }),
    );
    const first = open();
    await settle();
    first.destroy();
    answer({ ...SESSION });
    await settle();
    expect(connect).not.toHaveBeenCalled();
    const second = open();
    await settle();
    expect(connect).toHaveBeenCalledTimes(1);
    expect(hook.languageServerOf(second)?.connection).not.toBeNull();
  });

  test('while the client loads: nothing joins, and the file is free', async () => {
    vi.resetModules();
    const connect = connecting();
    let loaded: (addon: unknown) => void = () => {};
    vi.doMock('./addons', () => ({
      loadAddon: () =>
        new Promise((resolve) => {
          loaded = resolve;
        }),
      loadedAddon: () => null,
    }));
    prefs = await import('./prefs');
    lint = await import('./syntax-lint');
    hook = await import('./lsp-hook');
    const view = open();
    await settle();
    view.destroy();
    loaded({ connect });
    await settle();
    expect(connect).not.toHaveBeenCalled();
  });

  test('with a server joined: the client is let go', async () => {
    const connection = fakeConnection();
    addons.registerLoadedAddon('lsp', { connect: () => connection });
    const view = open();
    await settle();
    view.destroy();
    expect(connection.release).toHaveBeenCalledTimes(1);
  });

  test('a state the server sends after that is not drawn', async () => {
    const connect = connecting();
    addons.registerLoadedAddon('lsp', { connect });
    const view = open();
    await settle();
    const onState = nth(connect.mock.calls, 0)[2].onState;
    const dispatch = vi.spyOn(view, 'dispatch');
    onState({ state: 'closing' });
    view.destroy();
    await settle();
    expect(dispatch).not.toHaveBeenCalled();
    expect(() => onState({ state: 'closed' })).not.toThrow();
  });
});

describe('two editors on one file', () => {
  test('the second waits, says so, and takes over when the first closes', async () => {
    const connect = connecting();
    addons.registerLoadedAddon('lsp', { connect });
    const first = open();
    await settle();
    const second = open();
    await settle();
    expect(connect).toHaveBeenCalledTimes(1);
    expect(status(second)).toMatchObject({ state: 'elsewhere', label: 'TypeScript', message: 'The language server is serving another editor of this file' });
    first.destroy();
    await settle();
    expect(connect).toHaveBeenCalledTimes(2);
    expect(hook.languageServerOf(second)?.connection).not.toBeNull();
    expect(status(second)).toEqual(SESSION);
  });

  test('a waiting editor that closes is no longer waited for', async () => {
    const connect = connecting();
    addons.registerLoadedAddon('lsp', { connect });
    const first = open();
    await settle();
    const second = open();
    await settle();
    second.destroy();
    first.destroy();
    await settle();
    expect(connect).toHaveBeenCalledTimes(1);
  });

  test('several editors wait their turn, one after the other', async () => {
    const connect = connecting();
    addons.registerLoadedAddon('lsp', { connect });
    const first = open();
    await settle();
    const second = open();
    const third = open();
    await settle();
    first.destroy();
    await settle();
    expect(connect).toHaveBeenCalledTimes(2);
    second.destroy();
    await settle();
    expect(connect).toHaveBeenCalledTimes(3);
    expect(hook.languageServerOf(third)?.connection).not.toBeNull();
  });

  test('an editor let go while it asks does not free the file for the one that took it', async () => {
    const connect = connecting();
    addons.registerLoadedAddon('lsp', { connect });
    let answer: (session: LspOpenAnswer | null) => void = () => {};
    lspOpen.mockImplementationOnce(
      () =>
        new Promise<LspOpenAnswer | null>((resolve) => {
          answer = resolve;
        }),
    );
    const first = open();
    await settle();
    prefs.setPref('languageServers', false);
    prefs.setPref('languageServers', true);
    await settle();
    const second = open();
    await settle();
    expect(hook.languageServerOf(second)?.connection).not.toBeNull();
    answer({ unavailable: 'no-server' });
    await settle();
    expect(status(first)).toBeNull();
    // The second editor is still the one that talks to the server: a third waits for it.
    const third = open();
    await settle();
    expect(status(third)).toMatchObject({ state: 'elsewhere' });
  });

  test('editors of other files do not wait for each other', async () => {
    const connect = connecting();
    addons.registerLoadedAddon('lsp', { connect });
    open({ file: '/proj/one.ts' });
    open({ file: '/proj/two.ts' });
    await settle();
    expect(connect).toHaveBeenCalledTimes(2);
  });
});

describe('the language servers preference', () => {
  test("off lets the server go and brings the editor's own diagnostics back; on joins again", async () => {
    const connection = fakeConnection();
    const connect = connecting(connection);
    addons.registerLoadedAddon('lsp', { connect });
    const view = open();
    await settle();
    expect(lintExtension(view)).toEqual([]);
    prefs.setPref('languageServers', false);
    await settle();
    expect(connection.release).toHaveBeenCalledTimes(1);
    expect(hook.languageServerOf(view)?.connection).toBeNull();
    expect(status(view)).toBeNull();
    expect(lintExtension(view)).not.toEqual([]);
    prefs.setPref('languageServers', true);
    await settle();
    expect(connect).toHaveBeenCalledTimes(2);
    expect(lintExtension(view)).toEqual([]);
  });

  test('a box that became compact has no diagnostics of its own to get back', async () => {
    addons.registerLoadedAddon('lsp', { connect: () => fakeConnection() });
    const view = open();
    await settle();
    const context = hook.languageServerOf(view)?.context;
    if (!context) throw new Error('the editor has its link');
    context.compact = true;
    prefs.setPref('languageServers', false);
    await settle();
    expect(lintExtension(view)).toEqual([]);
  });

  test('off with nothing joined only clears the status', async () => {
    lspOpen.mockResolvedValue({ unavailable: 'not-installed' });
    const view = open();
    await settle();
    expect(status(view)).not.toBeNull();
    prefs.setPref('languageServers', false);
    await settle();
    expect(status(view)).toBeNull();
  });

  test('another preference changing does nothing here', async () => {
    addons.registerLoadedAddon('lsp', { connect: () => fakeConnection() });
    open();
    await settle();
    prefs.setPref('whitespace', true);
    await settle();
    expect(lspOpen).toHaveBeenCalledTimes(1);
  });
});

describe("finding an editor's link", () => {
  test('there is none for no editor, for a thing that is not one, or for an editor without language servers', () => {
    expect(hook.linkOf(null)).toBeNull();
    expect(hook.linkOf(undefined)).toBeNull();
    expect(hook.linkOf(partly<EditorView>({}))).toBeNull();
    expect(hook.languageServerOf(null)).toBeNull();
    const host = document.createElement('div');
    const bare = new EditorView({ state: EditorState.create({ doc: 'x' }), parent: host });
    expect(hook.languageServerOf(bare)).toBeNull();
    bare.destroy();
  });
});
