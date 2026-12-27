// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the window does for the tools of sessions: which of them changed something,
// the dialog of one session's changes with its Undo, and what open_in_axiboard
// shows. The main process is a fake one.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { OpenInAppRequest, SessionChangeRow, UndoAnswer } from '../../../common/ipc/session-changes-api';
import { must } from '../../../../testing/must';

const mode = vi.hoisted(() => ({ project: false, session: false }));
const fns = vi.hoisted(() => ({
  selectProject: vi.fn(),
  selectSession: vi.fn(() => Promise.resolve()),
  showSession: vi.fn(),
  sessions: new Map<string, unknown>(),
  open: new Map<string, unknown>(),
}));
vi.mock('../../app/shell/window-mode', () => ({ projectWindow: () => mode.project, sessionWindow: () => mode.session }));
vi.mock('../projects/drawers-render', () => ({ selectProject: fns.selectProject }));
vi.mock('../stopped-session/stopped-session', () => ({ selectSession: fns.selectSession }));
vi.mock('../../terminal/terminal-manager', () => ({ showSession: fns.showSession }));
vi.mock('../../app/shell/state', () => ({ sessionMap: () => fns.sessions, openSessions: fns.open }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const row = (id: number, more: Partial<SessionChangeRow> = {}): SessionChangeRow => ({ id, at: Date.UTC(2026, 0, 5, 10), what: `Change ${id}`, before: ['Name: Old'], after: ['Name: New'], canUndo: true, undoneAt: null, ...more });

let rows: SessionChangeRow[] = [];
let answer: UndoAnswer = { ok: true };
let changed = new Set<(ids: string[]) => void>();
let asked: ((request: OpenInAppRequest) => void) | null = null;
const api = {
  getChangedSessions: vi.fn(() => Promise.resolve(['s1'])),
  getSessionChanges: vi.fn(() => Promise.resolve(rows)),
  undoSessionChange: vi.fn((): Promise<UndoAnswer> => Promise.resolve(answer)),
  onSessionChangesChanged: (listener: (ids: string[]) => void) => {
    changed.add(listener);
    return () => {
      changed.delete(listener);
    };
  },
  onOpenInApp: (listener: (request: OpenInAppRequest) => void) => {
    asked = listener;
    return () => {
      asked = null;
    };
  },
};

const settle = (does: () => void) =>
  act(async () => {
    does();
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
  });
const texts = (selector: string): (string | null)[] => [...document.querySelectorAll(selector)].map((node) => node.textContent);
const click = (name: string) =>
  settle(() => {
    must([...document.querySelectorAll('button')].find((one) => one.textContent === name)).click();
  });
const tell = (ids: string[]) =>
  settle(() => {
    for (const listener of changed) listener(ids);
  });

let page: typeof import('./install');
let dialog: typeof import('./SessionChangesDialog');
let store: typeof import('../../state/session-changes');

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  Object.assign(mode, { project: false, session: false });
  fns.sessions.clear();
  fns.open.clear();
  changed = new Set();
  asked = null;
  answer = { ok: true };
  rows = [row(2), row(1, { canUndo: false, undoneAt: 5, before: [] })];
  Object.assign(window, { api });
  page = await import('./install');
  dialog = await import('./SessionChangesDialog');
  store = await import('../../state/session-changes');
});
const escape = () =>
  settle(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
// A dialog a test leaves open is closed, so that it is unmounted before the page is emptied.
afterEach(async () => {
  await escape();
  document.body.innerHTML = '';
});

test('the sessions that changed something are kept up to date, in every window', async () => {
  Object.assign(mode, { session: true });
  await settle(() => {
    page.installSessionChanges();
  });
  expect([store.hasSessionChanges('s1'), store.hasSessionChanges('s2')]).toEqual([true, false]);
  await tell(['s2']);
  expect([store.hasSessionChanges('s1'), store.hasSessionChanges('s2')]).toEqual([false, true]);
  expect(asked).toBeNull();
  Object.assign(mode, { session: false, project: true });
  await settle(() => {
    page.installSessionChanges();
  });
  expect(asked).toBeNull();
});

test('the main window goes to the tab or the session it is asked for', async () => {
  await settle(() => {
    page.installSessionChanges();
  });
  const ask = must<(request: OpenInAppRequest) => void>(asked);
  ask({ kind: 'project_tab', projectId: 'p1', tab: 'plan' });
  expect(fns.selectProject).toHaveBeenCalledWith('p1', { tab: 'plan' });
  const session = { sessionId: 's1' };
  fns.sessions.set('s1', session);
  ask({ kind: 'session', sessionId: 's1' });
  expect(fns.selectSession).toHaveBeenCalledWith(session);
  fns.open.set('s2', {});
  ask({ kind: 'session', sessionId: 's2' });
  expect(fns.showSession).toHaveBeenCalledWith('s2');
  ask({ kind: 'session', sessionId: 'gone' });
  expect(fns.selectSession).toHaveBeenCalledTimes(1);
  expect(fns.showSession).toHaveBeenCalledTimes(1);
});

test('the dialog says each change, undone ones too, and closes', async () => {
  await settle(() => {
    dialog.showSessionChanges('s1', 'Fix the parser');
  });
  expect(texts('.agent-setup-project')).toEqual(['Fix the parser']);
  expect(texts('.agent-setup-path')).toEqual(['Change 2', 'Change 1']);
  expect(texts('.agent-setup-line')).toEqual(['-Name: Old', '+Name: New', '+Name: New']);
  expect(texts('.agent-setup-status')).toEqual([...rows.map((one) => new Date(one.at).toLocaleString()), 'Undone']);
  expect(texts('.agent-setup-head button')).toEqual(['Undo']);
  await click('Close');
  expect(document.querySelector('.agent-setup-dialog')).toBeNull();
  expect(changed.size).toBe(0);
});

test('Undo undoes and reads again; a refusal says why under its change', async () => {
  await settle(() => {
    dialog.showSessionChanges('s1', 'Fix the parser');
  });
  answer = { ok: false, error: 'It was changed since, so it is left as it is.' };
  const read = api.getSessionChanges.mock.calls.length;
  await click('Undo');
  expect(api.undoSessionChange).toHaveBeenCalledWith('s1', 2);
  expect(texts('[role="alert"].agent-setup-note')).toEqual(['It was changed since, so it is left as it is.']);
  answer = { ok: true };
  rows = [row(2, { canUndo: false, undoneAt: 6 })];
  await click('Undo');
  expect(texts('[role="alert"].agent-setup-note')).toEqual([]);
  expect(texts('.agent-setup-head button')).toEqual([]);
  expect(api.getSessionChanges).toHaveBeenCalledTimes(read + 2);
});

test('a change made while the dialog is open shows, and Escape closes it', async () => {
  await settle(() => {
    dialog.showSessionChanges('s1', 'Fix the parser');
  });
  rows = [row(3), ...rows];
  await tell(['s1']);
  expect(texts('.agent-setup-path')).toEqual(['Change 3', 'Change 2', 'Change 1']);
  await escape();
  expect(document.querySelector('.agent-setup-dialog')).toBeNull();
});
