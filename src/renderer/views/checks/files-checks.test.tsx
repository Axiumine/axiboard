// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Two sessions on one file and who changed a file: the warning of a session's row, when it is read again, the list of the
// sessions that wrote a file, "Ask why", and the agents that know the files of a session.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import type { FileConflict, FileSession } from '../../../common/ipc/agents-checks-api';
import { agentsData } from '../agent-profiles/agents-view-state';
import { callsOf, must } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';

const asked = vi.hoisted(() => ({ can: true, open: vi.fn() }));
vi.mock('../agent-profiles/ask-dialog', () => ({ canAsk: () => asked.can, openAskDialog: asked.open }));

import { experiencedFirst, experienceNote, readExperience } from './experience';
import { FileConflictMark } from './FileConflictMark';
import { fileConflicts } from './file-conflicts';
import { openWhoChanged } from './who-changed';

type Api = typeof window.api;
type Listener = (...args: unknown[]) => void;
const listeners = new Map<string, Listener[]>();
const on =
  (name: string) =>
  (callback: Listener): (() => void) => {
    listeners.set(name, [...(listeners.get(name) ?? []), callback]);
    return () => {};
  };
const emit = (name: string, ...args: unknown[]): void => listeners.get(name)?.forEach((listener) => listener(...args));
const api = {
  getFileConflicts: vi.fn(),
  getFileSessions: vi.fn(),
  getAgentExperience: vi.fn(),
  openExternal: vi.fn(),
  onActivityChanged: on('activity'),
  onProcessExited: on('exited'),
  onCliBusyState: on('busy'),
};
const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  asked.can = true;
  listeners.clear();
  api.getFileConflicts.mockResolvedValue({});
  // Another api each time: the listeners are set once for each.
  window.api = partly<Api>(unchecked({ ...api }));
});

afterEach(async () => {
  await act(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
    return Promise.resolve();
  });
  cleanup();
  document.body.innerHTML = '';
  fileConflicts.set({});
  vi.useRealTimers();
});

describe('two sessions on one file', () => {
  const conflict = (file: string, how: FileConflict['how'] = 'changed'): FileConflict => ({ file, path: `src/${file}`, by: 'Refactor', how });

  test('the row says the first file and how many more, with every path in its title', async () => {
    api.getFileConflicts.mockResolvedValue({ s1: [conflict('orders.ts'), conflict('cart.ts', 'claimed')], s2: [conflict('tax.ts')], s3: [] });
    const view = render(
      <>
        <FileConflictMark sessionId="s1" />
        <FileConflictMark sessionId="s2" />
        <FileConflictMark sessionId="s3" />
        <FileConflictMark sessionId="none" />
      </>,
    );
    await pass();
    const marks = [...view.container.querySelectorAll('.agp-conflict')];
    expect(marks.map((mark) => mark.textContent)).toEqual(['orders.ts also changed by Refactor +1', 'tax.ts also changed by Refactor']);
    expect(marks[0]?.getAttribute('title')).toBe('orders.ts also changed by Refactor (src/orders.ts)\ncart.ts also claimed by Refactor (src/cart.ts)');
    expect(api.getFileConflicts).toHaveBeenCalledTimes(1);
  });

  test('events that come together are read once after a moment; a turn that starts reads nothing', async () => {
    render(<FileConflictMark sessionId="s1" />);
    await pass();
    emit('activity');
    emit('exited');
    emit('busy', 's1', false);
    await pass(1999);
    expect(api.getFileConflicts).toHaveBeenCalledTimes(1);
    api.getFileConflicts.mockResolvedValue({ s1: [conflict('orders.ts')] });
    await pass(1);
    expect(api.getFileConflicts).toHaveBeenCalledTimes(2);
    expect(document.body.textContent).toContain('orders.ts');
    emit('busy', 's1', true);
    await pass(5000);
    expect(api.getFileConflicts).toHaveBeenCalledTimes(2);
  });

  test('once no row is on screen nothing more is read, and the listeners are not set twice', async () => {
    const first = render(<FileConflictMark sessionId="s1" />);
    await pass();
    emit('activity');
    first.unmount();
    await pass(5000);
    emit('activity');
    await pass(5000);
    expect(api.getFileConflicts).toHaveBeenCalledTimes(1);
    render(<FileConflictMark sessionId="s1" />);
    await pass();
    expect(api.getFileConflicts).toHaveBeenCalledTimes(2);
    expect(listeners.get('activity')).toHaveLength(1);
  });

  test('a refusal, a failure or the same answer leave what was shown as it is', async () => {
    api.getFileConflicts.mockResolvedValue({ s1: [conflict('orders.ts')] });
    render(<FileConflictMark sessionId="s1" />);
    await pass();
    const before = fileConflicts.get();
    for (const answer of [() => Promise.resolve({ s1: [conflict('orders.ts')] }), () => Promise.resolve({ error: 'busy' }), () => Promise.reject(new Error('closed'))]) {
      api.getFileConflicts.mockImplementation(answer);
      emit('activity');
      await pass(2000);
      expect(fileConflicts.get()).toBe(before);
    }
  });
});

describe('who changed a file', () => {
  const row = (extra: Partial<FileSession>): FileSession => ({ sessionId: 's1', title: 'Fix cart', cli: 'claude', agent: null, edits: 1, at: '2026-01-05T10:00:00Z', pullRequests: [], canAsk: false, ...extra });
  const dialog = (): HTMLElement | null => document.querySelector('.agp-check-dialog');
  const buttons = (text: string): HTMLButtonElement[] => [...document.querySelectorAll('button')].filter((one) => one.textContent === text);
  async function open(path: string): Promise<void> {
    await act(() => {
      openWhoChanged(path);
      return Promise.resolve();
    });
    await pass();
  }

  test('says it is reading, then that no session changed the file', async () => {
    let answer: (rows: FileSession[]) => void = () => {};
    api.getFileSessions.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await open('/work/shop/src/cart.ts');
    expect(dialog()?.getAttribute('aria-label')).toBe('Who changed cart.ts');
    expect(dialog()?.textContent).toContain('Reading…');
    await act(() => {
      answer([]);
      return Promise.resolve();
    });
    expect(dialog()?.textContent).toContain('No indexed session changed this file.');
    await act(() => {
      fireEvent.keyDown(document, { key: 'a' });
      return Promise.resolve();
    });
    expect(dialog()).not.toBeNull();
    await act(() => {
      must(buttons('Close')[0]).click();
      return Promise.resolve();
    });
    expect(dialog()).toBeNull();
  });

  test('a refusal or a failure is said, not an empty history', async () => {
    api.getFileSessions.mockResolvedValue({ error: 'Not indexed yet.' });
    await open('C:\\work\\shop\\cart.ts');
    expect(dialog()?.textContent).toContain('Who changed cart.ts');
    expect(dialog()?.textContent).toContain('Not indexed yet.');
    expect(dialog()?.textContent).not.toContain('No indexed session');
    await act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
      return Promise.resolve();
    });
    api.getFileSessions.mockRejectedValue(new Error('The index is closed.'));
    await open('cart.ts');
    expect(dialog()?.textContent).toContain('The index is closed.');
  });

  test('each session says its agent, CLI and edits, and its pull requests open outside', async () => {
    api.getFileSessions.mockResolvedValue([row({ agent: { id: 'a1', name: 'Rev' }, edits: 3, pullRequests: ['https://example.test/pr/4'] }), row({ sessionId: 's2', title: 'Other' })]);
    await open('/work/cart.ts');
    expect(dialog()?.textContent).toContain('Rev · claude · 3 edits');
    expect(dialog()?.textContent).toContain('claude · 1 edit ·');
    must(buttons('example.test/pr/4')[0]).click();
    expect(api.openExternal).toHaveBeenCalledWith('https://example.test/pr/4');
    expect(buttons('Ask why')).toHaveLength(0);
  });

  test('Ask why asks about the session with its own agent, and with no agent named when that one cannot start', async () => {
    agentsData.set({ ...agentsData.get(), rows: [partly<AgentProfileRow>({ id: 'ok', status: 'active', approved: true }), partly<AgentProfileRow>({ id: 'off', status: 'archived', approved: true })] });
    const rows = [row({ sessionId: 'a', agent: { id: 'ok', name: 'Ok' }, canAsk: true }), row({ sessionId: 'b', agent: { id: 'off', name: 'Off' }, canAsk: true }), row({ sessionId: 'c', canAsk: true })];
    api.getFileSessions.mockResolvedValue(rows);
    const asks: unknown[] = [];
    for (const at of [0, 1, 2]) {
      await open('/work/cart.ts');
      await act(() => {
        must(buttons('Ask why')[at]).click();
        return Promise.resolve();
      });
      expect(dialog()).toBeNull();
      asks.push(callsOf(asked.open).at(-1)?.[0]);
    }
    const question = 'Why was cart.ts changed this way?';
    expect(asks).toEqual([
      { fromSessionId: 'a', question, profileId: 'ok' },
      { fromSessionId: 'b', question },
      { fromSessionId: 'c', question },
    ]);
  });

  test('a window that cannot ask offers no Ask why', async () => {
    asked.can = false;
    api.getFileSessions.mockResolvedValue([row({ canAsk: true })]);
    await open('/work/cart.ts');
    expect(buttons('Ask why')).toHaveLength(0);
  });
});

describe('the agents that worked on these files', () => {
  const agents = ['a', 'b', 'c', 'd'].map((id) => partly<AgentProfileRow>({ id }));

  test('come first by how often, the others in their order, with the count said', async () => {
    api.getAgentExperience.mockResolvedValue({ c: 2, b: 1 });
    const found = await readExperience('s1');
    expect(experiencedFirst(agents, found).map((agent) => agent.id)).toEqual(['c', 'b', 'a', 'd']);
    expect(experiencedFirst(agents.toReversed(), found).map((agent) => agent.id)).toEqual(['c', 'b', 'd', 'a']);
    expect(agents.map((agent) => agent.id)).toEqual(['a', 'b', 'c', 'd']);
    expect([experienceNote(found, 'c'), experienceNote(found, 'b'), experienceNote(found, 'a')]).toEqual(['2 sessions on these files', '1 session on these files', '']);
  });

  test('without a session, on a refusal or a failure the order stays', async () => {
    expect(await readExperience(undefined)).toEqual({});
    expect(api.getAgentExperience).not.toHaveBeenCalled();
    api.getAgentExperience.mockResolvedValue({ error: 'x' });
    expect(await readExperience('s1')).toEqual({});
    api.getAgentExperience.mockRejectedValue(new Error('x'));
    expect(await readExperience('s1')).toEqual({});
  });
});
