// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Showing, closing and dropping onto a terminal: the session in front (single view and grid), a terminal taken away, files
// dragged onto it, the wrappers other views put around showSession, and what is kept when the page is left.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FakeTerminal, apiCalls, installTerminalWorld, removeTerminalWorld } from '../../../testing/terminal-world';
import { askedOf, resetNeighbours, state } from '../../../testing/terminal-neighbours';
import { need } from '../../../testing/need-value';

vi.mock('../views/grid/grid-view', async () => (await import('../../../testing/terminal-neighbours')).gridView());
vi.mock('../app/shell/core', async () => (await import('../../../testing/terminal-neighbours')).core());
vi.mock('../app/shell/activity', async () => (await import('../../../testing/terminal-neighbours')).activity());
vi.mock('../views/plans/controller', async () => (await import('../../../testing/terminal-neighbours')).plans());
vi.mock('../app/shell/open-session', async () => (await import('../../../testing/terminal-neighbours')).openSession());
vi.mock('../app/shell/running', async () => (await import('../../../testing/terminal-neighbours')).running());
vi.mock('../views/genui/open', async () => (await import('../../../testing/terminal-neighbours')).genui());
vi.mock('../views/files/file-panel', async () => (await import('../../../testing/terminal-neighbours')).filePanel());
vi.mock('../views/session-window/session-window', async () => (await import('../../../testing/terminal-neighbours')).sessionWindow());
vi.mock('../views/task-runner/task-runner', async () => (await import('../../../testing/terminal-neighbours')).taskRunner());
vi.mock('../views/tiles/tile-view', async () => (await import('../../../testing/terminal-neighbours')).tiles());
vi.mock('../views/project-page/routing', async () => (await import('../../../testing/terminal-neighbours')).routing());
vi.mock('../app/nav/note-screen', async () => (await import('../../../testing/terminal-neighbours')).navBack());
vi.mock('../views/commands/CommandPalette', async () => (await import('../../../testing/terminal-neighbours')).palette());
vi.mock('../views/prompt-improver/PromptImproverMain', async () => (await import('../../../testing/terminal-neighbours')).improver());
vi.mock('../views/projects/helpers-island', async () => (await import('../../../testing/terminal-neighbours')).helpers());

import { app, openSessions, sessionMap } from '../app/shell/state';
import { createTerminalEntry, currentShowSession, destroySession, installTerminalManager, setupDragAndDrop, showSession, wrapShowSession } from './terminal-manager';
import type { TerminalSession } from './terminal-manager';
import { setPageGpu } from './terminal-gpu';
import type { GpuBudget } from './terminal-gpu';
import { wireSessions } from '../app/wire/sessions';
import { wireTerminal } from '../app/wire/terminal';

wireSessions();
wireTerminal();

let gpuCalls: string[];
let frames: FrameRequestCallback[];

beforeEach(() => {
  installTerminalWorld();
  resetNeighbours();
  openSessions.clear();
  sessionMap().clear();
  app.activeSessionId = null;
  app.gridViewActive = false;
  localStorage.clear();
  gpuCalls = [];
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.push(fn);
    return frames.length;
  });
  const budget: GpuBudget = {
    register() {},
    unregister: (id) => {
      gpuCalls.push(`unregister ${id}`);
    },
    touch() {},
    rekey() {},
    hold() {},
    active: () => [],
  };
  setPageGpu(budget);
});
afterEach(() => {
  for (const entry of [...openSessions.values()]) entry.terminal.dispose();
  openSessions.clear();
  setPageGpu(undefined);
  removeTerminalWorld();
  vi.restoreAllMocks();
});

const session = (patch: Partial<TerminalSession> = {}): TerminalSession => ({ sessionId: 's1', projectPath: '/work/demo', ...patch });
const make = (patch: Partial<TerminalSession> = {}) => {
  const entry = createTerminalEntry(session(patch));
  return { entry, terminal: need(FakeTerminal.all.at(-1), 'fake terminal') };
};
const runFrames = () => frames.splice(0).forEach((fn) => fn(0));

describe('destroySession', () => {
  test("closes the PTY, lets go of the GPU, disposes xterm, takes the element away and forgets the session's state", () => {
    const { entry, terminal } = make();
    const card = document.createElement('div');
    document.body.appendChild(card);
    state.cards.set('s1', card);
    destroySession('s1');
    expect(apiCalls('closeTerminal')).toEqual([['s1']]);
    expect(gpuCalls).toEqual(['unregister s1']);
    expect(terminal.disposed).toBe(1);
    expect(entry.element.isConnected).toBe(false);
    expect(openSessions.has('s1')).toBe(false);
    expect(state.forgot).toEqual(['s1']);
    expect(card.isConnected).toBe(false);
    expect(state.cards.has('s1')).toBe(false);
  });

  test('a terminal with no grid card leaves the grid alone', () => {
    make();
    const other = document.createElement('div');
    state.cards.set('s9', other);
    destroySession('s1');
    expect(state.cards.has('s9')).toBe(true);
  });

  test('a session with no terminal only forgets its history and, for a raw terminal, its place for the next start', () => {
    localStorage.setItem('terminalHistory.v1', JSON.stringify({ t1: { text: 'x', savedAt: 1 } }));
    localStorage.setItem('persistedRawTerminals.v1', JSON.stringify([{ sessionId: 't1', type: 'terminal', projectPath: '/w' }]));
    sessionMap().set('t1', { sessionId: 't1', type: 'terminal' });
    destroySession('t1');
    expect(JSON.parse(localStorage.getItem('terminalHistory.v1') ?? '{}')).toEqual({});
    expect(JSON.parse(localStorage.getItem('persistedRawTerminals.v1') ?? '[]')).toEqual([]);
    expect(apiCalls('closeTerminal')).toEqual([]);
    expect(state.forgot).toEqual([]);
  });

  test('keeps the raw terminal for the next start when asked, and keeps the tail of a session that goes on', () => {
    const { entry } = make({ type: 'terminal' });
    Object.assign(entry.terminal.buffer, { active: { viewportY: 0, baseY: 0, length: 1, getLine: () => ({ translateToString: () => 'tail' }) } });
    localStorage.setItem('persistedRawTerminals.v1', JSON.stringify([{ sessionId: 's1', type: 'terminal', projectPath: '/work/demo' }]));
    destroySession('s1', { forgetPersisted: false, preserveHistory: true });
    expect(JSON.parse(localStorage.getItem('persistedRawTerminals.v1') ?? '[]')).toHaveLength(1);
    expect(need((JSON.parse(localStorage.getItem('terminalHistory.v1') ?? '{}') as Record<string, { text: string }>).s1, 'saved tail').text).toBe('tail');
  });

  test('a session that is not a raw terminal has nothing to forget for the next start', () => {
    make({ type: 'claude' });
    localStorage.setItem('persistedRawTerminals.v1', JSON.stringify([{ sessionId: 's1', type: 'terminal', projectPath: '/w' }]));
    destroySession('s1');
    expect(JSON.parse(localStorage.getItem('persistedRawTerminals.v1') ?? '[]')).toHaveLength(1);
  });

  test('preserving the history of a session with no terminal saves nothing', () => {
    expect(() => destroySession('ghost', { preserveHistory: true })).not.toThrow();
    expect(localStorage.getItem('terminalHistory.v1')).toBeNull();
  });
});

describe('showSession in the single view', () => {
  test('makes the terminal the only one visible, and tells the shell, the header, the tiles and the back button', () => {
    const first = make({ sessionId: 's1' });
    const second = make({ sessionId: 's2' });
    first.entry.element.classList.add('visible');
    sessionMap().set('s2', { sessionId: 's2', projectPath: '/work/other' });
    showSession('s2');
    runFrames();
    expect(first.entry.element.classList.contains('visible')).toBe(false);
    expect(second.entry.element.classList.contains('visible')).toBe(true);
    expect(document.getElementById('placeholder')?.style.display).toBe('none');
    expect(document.querySelector('[data-session-id="s2"]')?.classList.contains('active')).toBe(true);
    expect(document.querySelector('[data-session-id="s1"]')?.classList.contains('active')).toBe(false);
    for (const name of ['leaveTaskLogView', 'setActiveSession', 'clearNotifications', 'hidePlanViewer', 'syncTileLayout', 'onSessionShown', 'noteScreen']) expect(askedOf(name).length).toBeGreaterThan(0);
    expect(askedOf('setActiveSession')).toEqual([['s2']]);
    expect(askedOf('showTerminalHeader')).toEqual([[{ sessionId: 's2', projectPath: '/work/other' }]]);
    expect(second.terminal.handlers.data).not.toBeNull();
  });

  test("a session known only by its terminal uses that entry's own row for the header", () => {
    const { entry } = make();
    showSession('s1');
    expect(askedOf('showTerminalHeader')).toEqual([[entry.session]]);
  });

  test('a session with no terminal and no row still goes in front, with no header and nothing to fit', () => {
    showSession('nowhere');
    expect(askedOf('setActiveSession')).toEqual([['nowhere']]);
    expect(askedOf('showTerminalHeader')).toEqual([]);
    expect(askedOf('syncTileLayout')).toEqual([]);
  });

  test('a session with a row but no terminal gets its header only', () => {
    sessionMap().set('r1', { sessionId: 'r1' });
    showSession('r1');
    expect(askedOf('showTerminalHeader')).toHaveLength(1);
    expect(askedOf('syncTileLayout')).toEqual([]);
  });

  test('the sidebar row that was active is cleared, and a session with no row in the sidebar is fine', () => {
    make({ sessionId: 's3' });
    showSession('s3');
    expect(document.querySelector('.session-item.active')).toBeNull();
  });
});

describe('showSession in the grid', () => {
  beforeEach(() => {
    app.gridViewActive = true;
  });

  test('sets the grid up when it is not, wraps a new terminal in a card, fits it and focuses it a frame later', () => {
    make({ sessionId: 's1' });
    make({ sessionId: 's2' });
    showSession('s1');
    runFrames();
    expect(askedOf('showGridView')).toHaveLength(1);
    expect(askedOf('wrapInGridCard')).toEqual([['s1']]);
    expect(askedOf('focusGridCard')).toEqual([['s1']]);
    expect(document.getElementById('grid-viewer-count')?.textContent).toBe('1 session');
    showSession('s2');
    runFrames();
    expect(document.getElementById('grid-viewer-count')?.textContent).toBe('2 sessions');
    expect(askedOf('showGridView')).toHaveLength(1);
  });

  test('a terminal already in the grid is only focused', () => {
    make();
    state.cards.set('s1', document.createElement('div'));
    document.getElementById('terminals')?.classList.add('grid-layout');
    showSession('s1');
    expect(askedOf('focusGridCard')).toEqual([['s1']]);
    expect(askedOf('wrapInGridCard')).toEqual([]);
    expect(askedOf('showGridView')).toEqual([]);
  });

  test('a session with no terminal has nothing to put in the grid', () => {
    document.getElementById('terminals')?.classList.add('grid-layout');
    showSession('nowhere');
    expect(askedOf('wrapInGridCard')).toEqual([]);
    expect(askedOf('focusGridCard')).toEqual([]);
    expect(askedOf('setActiveSession')).toEqual([['nowhere']]);
  });
});

describe('the wrappers around showSession', () => {
  test('every caller goes through the latest wrapper, which may call the one it wraps', () => {
    const before = currentShowSession();
    const seen: string[] = [];
    wrapShowSession((current) => (id, ...rest) => {
      seen.push(`first ${id}`);
      return current(id, ...rest);
    });
    wrapShowSession((current) => (id, ...rest) => {
      seen.push(`second ${id}`);
      return current(id, ...rest);
    });
    showSession('nowhere', 'extra');
    expect(seen).toEqual(['second nowhere', 'first nowhere']);
    expect(askedOf('setActiveSession')).toEqual([['nowhere']]);
    expect(currentShowSession()).not.toBe(before);
    wrapShowSession(() => before);
    expect(currentShowSession()).toBe(before);
  });
});

describe('dropping files onto a terminal', () => {
  const drag = (type: string, init: { files?: File[] } = {}) => {
    const event = new Event(type, { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown };
    event.dataTransfer = { dropEffect: '', files: init.files ?? [] };
    return event;
  };

  test('shows it is a target while something is over it, and not once it has left, however many things entered', () => {
    const container = document.createElement('div');
    setupDragAndDrop(container, () => 's1');
    container.dispatchEvent(drag('dragenter'));
    container.dispatchEvent(drag('dragenter'));
    expect(container.classList.contains('drag-over')).toBe(true);
    const over = drag('dragover');
    container.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(Reflect.get(over, 'dataTransfer')).toMatchObject({ dropEffect: 'copy' });
    container.dispatchEvent(drag('dragleave'));
    expect(container.classList.contains('drag-over')).toBe(true);
    container.dispatchEvent(drag('dragleave'));
    expect(container.classList.contains('drag-over')).toBe(false);
    container.dispatchEvent(drag('dragleave'));
    container.dispatchEvent(drag('dragenter'));
    expect(container.classList.contains('drag-over')).toBe(true);
  });

  test('a drop types the escaped paths of the files for the session, as it is now', () => {
    const container = document.createElement('div');
    let id = 's1';
    setupDragAndDrop(container, () => id);
    container.classList.add('drag-over');
    id = 'moved';
    container.dispatchEvent(drag('drop', { files: [new File([''], 'a b.txt'), new File([''], "it's.txt")] }));
    expect(container.classList.contains('drag-over')).toBe(false);
    expect(apiCalls('sendInput')).toEqual([['moved', "'/drop/a b.txt' '/drop/it'\\''s.txt'"]]);
  });

  test('a drop with no files types nothing', () => {
    const container = document.createElement('div');
    setupDragAndDrop(container, () => 's1');
    container.dispatchEvent(drag('drop'));
    expect(apiCalls('sendInput')).toEqual([]);
  });

  test('the terminal made by the manager takes drops too', () => {
    const { entry } = make();
    entry.element.dispatchEvent(drag('drop', { files: [new File([''], 'z.txt')] }));
    expect(apiCalls('sendInput')).toEqual([['s1', "'/drop/z.txt'"]]);
  });
});

describe('installTerminalManager and leaving the page', () => {
  test("keeps each terminal's tail and the raw terminals still open, and not a closed one", () => {
    installTerminalManager();
    const rawOpen = make({ sessionId: 't1', type: 'terminal' });
    const rawClosed = make({ sessionId: 't2', type: 'terminal' });
    const agent = make({ sessionId: 'a1', type: 'claude' });
    for (const item of [rawOpen, rawClosed, agent]) Object.assign(item.entry.terminal.buffer, { active: { viewportY: 0, baseY: 0, length: 1, getLine: () => ({ translateToString: () => `tail ${item.entry.session.sessionId}` }) } });
    rawClosed.entry.closed = true;
    window.dispatchEvent(new Event('beforeunload'));
    const tails = JSON.parse(localStorage.getItem('terminalHistory.v1') ?? '{}') as Record<string, { text: string }>;
    expect(Object.keys(tails).sort((a, b) => a.localeCompare(b))).toEqual(['a1', 't1', 't2']);
    const raw = JSON.parse(localStorage.getItem('persistedRawTerminals.v1') ?? '[]') as { sessionId: string }[];
    expect(raw.map((row) => row.sessionId)).toEqual(['t1']);
  });
});
