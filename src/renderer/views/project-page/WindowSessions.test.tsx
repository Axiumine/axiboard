// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab of a project's own window: its sessions, and the conversation of the one chosen.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../projects/helpers-island', () => ({
  projectHelpers: () => ({
    projectSessionsAll: (project: { sessions: PSession[] }) => project.sessions,
    sessionTitle: (session: PSession) => `Title of ${session.sessionId}`,
    sessionActivity: () => 'idle',
  }),
}));
vi.mock('../projects/menus-items', () => ({ sessionMenuItems: (session: PSession) => [{ label: `menu of ${session.sessionId}` }] }));
vi.mock('../../app/shell/activity', () => ({ sessionEventTime: (session: PSession) => Number(session.at) }));
vi.mock('../chat/ChatPanel', () => ({
  ChatPanel: ({ sessionId, onOpenTerminal }: { sessionId: string; onOpenTerminal: () => void }) => (
    <button type="button" className="chat" onClick={onOpenTerminal}>
      {`chat of ${sessionId}`}
    </button>
  ),
}));

import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { closeContextMenu, openContextMenu } from '../../ui/context-menu';
import type { PProject, PSession } from '../projects/types';
import { leaveWindowSessions, renderWindowSessions } from './WindowSessions';
import { windowSession } from './window-session';

const api = { runInMainWindow: vi.fn(() => Promise.resolve(true)) };
const session = (sessionId: string, at: number): PSession => partly<PSession>({ sessionId, at });
const project = partly<PProject>({ id: 'p1', sessions: [session('older', 1), session('newer', 2)] });
let body: HTMLElement;
const show = (of: PProject = project): Promise<void> =>
  act(async () => {
    renderWindowSessions(of, body);
    await Promise.resolve();
  });
const rows = (): HTMLButtonElement[] => [...body.querySelectorAll<HTMLButtonElement>('.window-session')];
const chat = (): HTMLElement => must(body.querySelector<HTMLElement>('.chat'));

beforeEach(() => {
  api.runInMainWindow.mockClear();
  Object.assign(window, { api });
  windowSession.set(null);
  body = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
  closeContextMenu();
  body.remove();
  act(leaveWindowSessions);
});

describe('the sessions of a project in its own window', () => {
  test('are listed from the last one used, and the first is open until another is chosen', async () => {
    await show();
    expect(rows().map((row) => [row.textContent, row.getAttribute('aria-current')])).toEqual([
      ['OpenTitle of newer', 'true'],
      ['OpenTitle of older', null],
    ]);
    expect(chat().textContent).toBe('chat of newer');
    fireEvent.click(must(rows()[1]));
    expect([chat().textContent, body.querySelector('h3')?.textContent, windowSession.get()]).toEqual(['chat of older', 'Title of older', 'older']);
    act(() => windowSession.set('gone'));
    expect(chat().textContent).toBe('chat of newer');
  });

  test('have their terminals in the main window', async () => {
    await show();
    fireEvent.click(must([...body.querySelectorAll('button')].find((button) => button.textContent === 'Open terminal')));
    fireEvent.click(chat());
    expect(api.runInMainWindow.mock.calls).toEqual([
      ['selectSession', [expect.objectContaining({ sessionId: 'newer' })]],
      ['selectSession', [expect.objectContaining({ sessionId: 'newer' })]],
    ]);
  });

  test('have the menu they have in the lists, and the arrows go from one to the next', async () => {
    await show();
    const [first, second] = rows();
    fireEvent.contextMenu(must(second), { clientX: 5, clientY: 5 });
    expect(openContextMenu()?.textContent).toBe('menu of older');
    must(first).focus();
    fireEvent.keyDown(must(first), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(must(second), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(must(second), { key: 'ArrowUp' });
    fireEvent.keyDown(must(first), { key: 'a' });
    expect(document.activeElement).toBe(first);
  });

  test('may be none', async () => {
    await show(partly<PProject>({ id: 'p2', sessions: [] }));
    expect(body.textContent).toBe('This project has no sessions yet.');
  });

  test('are let go only when the page has taken their place away', async () => {
    await show();
    act(leaveWindowSessions);
    expect(rows()).toHaveLength(2);
    body.remove();
    act(leaveWindowSessions);
    expect(rows()).toHaveLength(0);
    act(leaveWindowSessions);
  });
});
