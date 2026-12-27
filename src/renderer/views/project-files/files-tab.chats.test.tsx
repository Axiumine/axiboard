// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Files tab's chats: which ones run, adding a file to one of them or to a new one, and what the menu offers.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

interface MenuRow {
  label?: string;
  head?: string;
  disabled?: boolean;
  hint?: string;
  submenu?: MenuRow[] | null;
  onClick?: () => unknown;
}

import { must, setHtml } from '../../../../testing/dom-query';
import { ROOT, installApi, loadTab } from '../../../../testing/files-tab-coverage-world';
import type { TabWorld } from '../../../../testing/files-tab-coverage-world';
import { app } from '../../app/shell/state';

interface Entry {
  name: string;
  relativePath: string;
  type: string;
  viewable?: boolean;
}
const FILE: Entry = { name: 'a.md', relativePath: 'docs/a.md', type: 'file', viewable: true };
const DIR: Entry = { name: 'docs', relativePath: 'docs', type: 'directory' };

let world: TabWorld;
beforeEach(async () => {
  Object.assign(app, { cachedProjectTreeAll: null });
  world = await loadTab();
  setHtml(world.viewer, '<div class="ws-editor-area"><div id="ws-editor"></div></div><div id="ws-files-list"></div>');
});
afterEach(() => {
  vi.useRealTimers();
});

const labels = (rows: MenuRow[]): Array<string | undefined> => rows.map((row) => row.label ?? row.head);
const rowOf = (rows: MenuRow[], label: string): MenuRow => must(rows.find((row) => row.label === label));

describe('chats', () => {
  const sessions = [
    { sessionId: 's1', runtime: 'claude', title: 'Older', projectPath: ROOT, modified: '2026-01-01T10:00:00.000Z' },
    { sessionId: 's2', runtime: 'codex', title: 'Newer chat with a rather long title to cut', projectPath: ROOT, modified: '2026-01-01T12:00:00.000Z' },
    { sessionId: 's3', runtime: 'claude', title: 'A shell', projectPath: ROOT, modified: '2026-01-01T13:00:00.000Z', type: 'terminal' },
    { sessionId: 's4', runtime: 'claude', title: 'Not running', projectPath: ROOT, modified: '2026-01-01T14:00:00.000Z' },
  ];

  test('the running chats of the project, the newest first, without the terminals and the ones not running', () => {
    world.globals.projectSessionsAll = () => sessions;
    world.globals.activePtyIds = new Set(['s1', 's2', 's3']);
    expect(world.tab.runningChatsOf(world.project).map((s) => s.sessionId)).toEqual(['s2', 's1']);
    world.globals.activePtyIds = undefined;
    expect(world.tab.runningChatsOf(world.project)).toEqual([]);
    world.globals.activePtyIds = new Set(['s1', 's2']);
    world.globals.sessionEventTime = () => 0;
    expect(world.tab.runningChatsOf(world.project).map((s) => s.sessionId)).toEqual(['s2', 's1']);
    world.globals.projectSessionsAll = () => [{ sessionId: 's1' }, { sessionId: 's2' }];
    expect(world.tab.runningChatsOf(world.project).map((s) => s.sessionId)).toEqual(['s1', 's2']);
    world.globals.projectSessionsAll = () => [
      { sessionId: 's1', modified: 'not a date' },
      { sessionId: 's2', modified: '2026-01-01T00:00:00.000Z' },
    ];
    expect(world.tab.runningChatsOf(world.project).map((s) => s.sessionId)).toEqual(['s2', 's1']);
  });

  test('a file is added to a chat as a mention, and the chat is opened', () => {
    const api = installApi({ sendInput: undefined });
    const session = must(sessions[0]);
    world.tab.addFileToChat(session, `${ROOT}/docs/a b.md`);
    expect(api.sendInput).toHaveBeenCalledWith('s1', '@"docs/a b.md" ');
    expect(world.log).toContainEqual(['openSession', session]);
  });

  test('the menu: no chat is disabled, one is named, several are a list; a new chat per CLI', () => {
    world.globals.activePtyIds = new Set<string>();
    world.globals.projectSessionsAll = () => sessions;
    let rows = world.tab.chatMenuItems(world.project, ROOT, FILE);
    expect(rows[0]).toMatchObject({ label: 'Add File to Chat', disabled: true, hint: 'no running chat' });
    expect(labels(rows)).toEqual(['Add File to Chat', 'Add File to New Chat']);
    expect(labels(rowOf(rows, 'Add File to New Chat').submenu ?? [])).toEqual(['Claude', 'Codex', 'OpenCode']);
    world.globals.activePtyIds = new Set(['s2']);
    rows = world.tab.chatMenuItems(world.project, ROOT, DIR);
    expect(rows[0]).toMatchObject({ label: 'Add Folder to Chat', hint: 'Newer chat with a rather lon' });
    installApi({ sendInput: undefined });
    rows[0]?.onClick?.();
    world.globals.activePtyIds = new Set(['s1', 's2']);
    rows = world.tab.chatMenuItems(world.project, ROOT, FILE);
    expect(labels(rows[0]?.submenu ?? [])).toEqual(['Newer chat with a rather long title to cut', 'Older']);
    rows[0]?.submenu?.[0]?.onClick?.();
  });

  test('a new chat is started with the options, and gets the mention once its CLI has gone quiet; or after twenty seconds', async () => {
    vi.useFakeTimers();
    const listeners: Array<(id: unknown) => void> = [];
    const api = installApi({
      sendInput: undefined,
      onTerminalData: (listener: (id: unknown) => void) => {
        listeners.push(listener);
      },
    });
    await world.tab.addFileToNewChat(world.project, `${ROOT}/docs/a.md`, 'codex');
    expect(world.log).toContainEqual(['launchNewSession', expect.objectContaining({ projectPath: ROOT }), { model: 'default', runtime: 'codex' }]);
    expect(world.tab.chatPrefills.has('new-1')).toBe(true);
    listeners[0]?.('someone-else');
    listeners[0]?.('new-1');
    await vi.advanceTimersByTimeAsync(899);
    expect(api.sendInput).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(api.sendInput).toHaveBeenCalledWith('new-1', 'docs/a.md ');
    expect(world.tab.chatPrefills.has('new-1')).toBe(false);
    world.tab.sendChatPrefill('new-1');
    expect(api.sendInput).toHaveBeenCalledTimes(1);
    world.tab.prefillChatWhenReady('late', 'text ');
    expect(listeners).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20000);
    expect(api.sendInput).toHaveBeenLastCalledWith('late', 'text ');
  });

  test('output after the deadline sends at once; a session that did not start gets no mention', async () => {
    vi.useFakeTimers();
    const listeners: Array<(id: unknown) => void> = [];
    const api = installApi({
      sendInput: undefined,
      onTerminalData: (listener: (id: unknown) => void) => {
        listeners.push(listener);
      },
    });
    world.tab.prefillChatWhenReady('s9', 'x ');
    await vi.advanceTimersByTimeAsync(19000);
    vi.setSystemTime(Date.now() + 5000);
    listeners[0]?.('s9');
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sendInput).toHaveBeenCalledWith('s9', 'x ');
    world.globals.launchNewSession = () => Promise.resolve(undefined);
    await world.tab.addFileToNewChat(world.project, `${ROOT}/a.md`, 'claude');
    expect(world.tab.chatPrefills.size).toBe(0);
  });

  test('without a terminal feed there is no listening, only the deadline', async () => {
    vi.useFakeTimers();
    const api = installApi({ sendInput: undefined });
    world.tab.prefillChatWhenReady('s9', 'x ');
    await vi.advanceTimersByTimeAsync(20000);
    expect(api.sendInput).toHaveBeenCalledWith('s9', 'x ');
  });
});
