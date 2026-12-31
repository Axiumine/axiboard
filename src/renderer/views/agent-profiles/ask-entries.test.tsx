// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ways into Ask an agent and back: the command, the menus of a session and of a selected text, the header button,
// Insert and Copy of a session born from Ask, and the request to consult an agent.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('./ActionsTab-run', () => ({ currentSelection: vi.fn(() => '') }));
vi.mock('../chat/chat-insert', () => ({ holdsChat: vi.fn(() => false), insertFromElsewhere: vi.fn(), focusChatField: vi.fn() }));
vi.mock('./quality-open', () => ({ openReview: vi.fn(), openDuelCompare: vi.fn() }));
vi.mock('./ask-open', () => ({ openAsk: vi.fn(() => Promise.resolve()) }));
vi.mock('./QualityBar', () => ({ QualityBar: () => null }));

import { agentRow, fakeApi, type FakeApi } from '../../../../testing/agent-page-kit';
import { byId, must } from '../../../../testing/must';
import { openSessions, sessionMap } from '../../app/shell/state';
import { sessionInFront } from '../../state/claude-accounts';
import { closeContextMenu } from '../../ui/context-menu';
import { focusChatField, holdsChat, insertFromElsewhere } from '../chat/chat-insert';
import { currentSelection } from './ActionsTab-run';
import { agentActions } from './agent-actions';
import { agentsData } from './agents-view-state';
import { showChatSelectionMenu } from './ask-chat-menu';
import { askFromHere } from './ask-command';
import { canAsk, openAskDialog, setAskDialogOpener } from './ask-dialog';
import { installAsk } from './ask-install';
import { askAgentEntries, askMenuItem } from './ask-menu';
import { openAsk } from './ask-open';
import { showAskMenu } from './ask-session-menu';
import { AskHeader } from './AskHeader';
import { AskReturn } from './AskReturn';
import { openReview } from './quality-open';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { OpenSessionEntry } from '../../app/shell/state';
import type { AgentProfile } from '../../../../shared/src/agent-profile';

let page: FakeApi;
let alert: MockInstance<typeof window.alert>;
const opened = vi.fn(() => Promise.resolve());

const rows = [agentRow({ id: 'a1', name: 'Reviewer', callable: true }), agentRow({ id: 'a2', name: 'Tester' })];
const origin = { sessionId: 'from', title: 'Fix the login of the shop before Friday', canInsert: true };

/** `run` inside act, with what it starts on the promises let through. */
const later = (run: () => unknown): Promise<void> =>
  act(async () => {
    run();
    await Promise.resolve();
  });

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  agentsData.set({ status: 'ready', rows, error: '' });
  setAskDialogOpener(opened);
  opened.mockClear();
  vi.mocked(holdsChat).mockReset().mockReturnValue(false);
  vi.mocked(insertFromElsewhere).mockClear();
  vi.mocked(focusChatField).mockClear();
  vi.mocked(currentSelection).mockReturnValue('');
  vi.mocked(openReview).mockClear();
  sessionMap().clear();
  openSessions.clear();
  sessionInFront.set(null);
});

afterEach(() => {
  closeContextMenu();
  cleanup();
  setAskDialogOpener(null);
  document.getSelection()?.removeAllRanges();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const flush = async (): Promise<void> => {
  await later(() => {});
};
const click = async (element: Element): Promise<void> => {
  await later(() => {
    fireEvent.click(element);
  });
};
const labels = (): (string | null)[] => [...document.querySelectorAll('.ctx-label')].map((node) => node.textContent);
const item = (label: string): HTMLElement =>
  must(
    [...document.querySelectorAll<HTMLElement>('.ctx-item')].find((row) => row.querySelector('.ctx-label')?.textContent === label),
    label,
  );
const terminal = (selection: string, rects: number) => ({
  getSelection: () => selection,
  focus: vi.fn(),
  element: { isConnected: true, getClientRects: () => ({ length: rects }) },
});

describe('the command and the menus', () => {
  test('where no window can ask, the command does nothing and no menu offers it', async () => {
    setAskDialogOpener(null);
    expect(canAsk()).toBe(false);
    expect(askFromHere()).toBe(false);
    await openAskDialog();
    expect(opened).not.toHaveBeenCalled();
    expect(currentSelection).not.toHaveBeenCalled();
  });

  test('the command opens the dialog with what is selected, and with nothing when it is blank', () => {
    vi.mocked(currentSelection).mockReturnValue('a text');
    expect(askFromHere()).toBe(true);
    expect(opened).toHaveBeenLastCalledWith({ selection: 'a text' });
    vi.mocked(currentSelection).mockReturnValue('  \n');
    askFromHere();
    expect(opened).toHaveBeenLastCalledWith({});
  });

  test('a menu names the agents that can answer, six at most, and another to choose', () => {
    agentsData.set({ status: 'ready', rows: [...Array.from({ length: 8 }, (_, at) => agentRow({ id: `n${at}`, name: `Agent ${at}` })), agentRow({ id: 'off', approved: false })], error: '' });
    const entries = askAgentEntries({ selection: 'x' });
    expect(entries).toHaveLength(8);
    const menu = askMenuItem({ selection: 'x' });
    expect(menu.label).toBe('Ask an agent');
    expect(menu.submenu?.map((entry) => (entry && 'label' in entry ? entry.label : ''))).toContain('Choose another…');
    const first = must(entries[0] || null);
    const last = must(entries.at(-1) || null);
    if ('onClick' in first) first.onClick?.();
    expect(opened).toHaveBeenLastCalledWith({ selection: 'x', profileId: 'n0' });
    if ('onClick' in last) last.onClick?.();
    expect(opened).toHaveBeenLastCalledWith({ selection: 'x' });
  });

  test('with no agent the menu has only the way to the dialog', () => {
    agentsData.set({ status: 'ready', rows: [], error: '' });
    expect(askAgentEntries({})).toMatchObject([{ label: 'Ask an agent…' }]);
  });
});

describe('the menu of a session', () => {
  const anchor = (): Element => document.body.appendChild(document.createElement('button'));

  test('asks about the session with the text selected in its terminal', async () => {
    openSessions.set('s1', partly<OpenSessionEntry>({ terminal: unchecked(terminal('from the terminal', 1)) }));
    showAskMenu('s1', anchor());
    await click(item('Tester'));
    expect(opened).toHaveBeenLastCalledWith({ fromSessionId: 's1', selection: 'from the terminal', profileId: 'a2' });
  });

  test('takes the page’s selection where the terminal has none, and none when it is blank', async () => {
    openSessions.set('s1', partly<OpenSessionEntry>({ terminal: unchecked(terminal('', 1)) }));
    const text = document.body.appendChild(document.createElement('p'));
    text.textContent = 'from the chat';
    document.getSelection()?.selectAllChildren(text);
    showAskMenu('s1', anchor());
    await click(item('Reviewer'));
    expect(opened).toHaveBeenLastCalledWith({ fromSessionId: 's1', selection: 'from the chat', profileId: 'a1' });
    document.getSelection()?.removeAllRanges();
    showAskMenu('s2', anchor());
    await click(item('Choose another…'));
    expect(opened).toHaveBeenLastCalledWith({ fromSessionId: 's2' });
  });

  test('offers a review of its work', async () => {
    showAskMenu('s1', anchor());
    await click(item('Ask a review of its work…'));
    expect(openReview).toHaveBeenCalledWith('s1');
  });

  test('lets the session consult only the callable agents, and a shell none', () => {
    showAskMenu('s1', anchor());
    expect(labels()).toContain('Let this session ask…');
    closeContextMenu();
    sessionMap().set('sh', { sessionId: 'sh', type: 'terminal' });
    showAskMenu('sh', anchor());
    expect(labels()).not.toContain('Let this session ask…');
    closeContextMenu();
    agentsData.set({ status: 'ready', rows: [agentRow()], error: '' });
    showAskMenu('s1', anchor());
    expect(labels()).not.toContain('Let this session ask…');
  });

  const consult = async (sessionId: string): Promise<void> => {
    showAskMenu(sessionId, anchor());
    await click(item('Let this session ask…'));
    await click(must([...document.querySelectorAll<HTMLElement>('.ctx-submenu .ctx-item')][0], 'the callable agent'));
  };

  test('the request to consult is typed by main in a terminal, and the cursor goes there', async () => {
    const shown = terminal('', 1);
    openSessions.set('s1', partly<OpenSessionEntry>({ terminal: unchecked(shown) }));
    must(page.api.insertAgentRequest).mockResolvedValue({ ok: true, text: 'Ask the agent Reviewer: ' });
    await consult('s1');
    expect(page.api.insertAgentRequest).toHaveBeenCalledWith('s1', 'a1', 'type');
    expect(shown.focus).toHaveBeenCalled();
    expect(insertFromElsewhere).not.toHaveBeenCalled();
    expect(focusChatField).not.toHaveBeenCalled();
  });

  test('in a Chat it goes into the box, and the box takes the cursor when the terminal is not on screen', async () => {
    vi.mocked(holdsChat).mockReturnValue(true);
    openSessions.set('s1', partly<OpenSessionEntry>({ terminal: unchecked(terminal('', 0)) }));
    must(page.api.insertAgentRequest).mockResolvedValue({ ok: true, text: 'Ask Reviewer: ' });
    await consult('s1');
    expect(page.api.insertAgentRequest).toHaveBeenCalledWith('s1', 'a1', 'draft');
    expect(insertFromElsewhere).toHaveBeenCalledWith('s1', 'Ask Reviewer: ', 'text');
    expect(focusChatField).toHaveBeenCalledWith('s1');
  });

  test('a refusal of main is said, nothing is put anywhere and no cursor moves', async () => {
    must(page.api.insertAgentRequest).mockResolvedValue({ error: 'The session waits for your permission.' });
    await consult('s1');
    expect(alert).toHaveBeenCalledWith('The session waits for your permission.');
    must(page.api.insertAgentRequest).mockRejectedValue(new Error('gone'));
    await consult('s1');
    expect(alert).toHaveBeenLastCalledWith('gone');
    expect(insertFromElsewhere).not.toHaveBeenCalled();
    expect(focusChatField).not.toHaveBeenCalled();
  });
});

describe('the menu on a selected text of the Chat', () => {
  const panel = (): HTMLElement => {
    render(
      <div data-testid="panel" onContextMenu={(event) => showChatSelectionMenu(event, 's1')}>
        <p>the answer</p>
        <textarea aria-label="box" defaultValue="draft" />
      </div>,
    );
    return screen.getByTestId('panel');
  };
  const select = (node: Node): void => document.getSelection()?.selectAllChildren(node);
  const rightClick = (node: Element): boolean => fireEvent.contextMenu(node, { clientX: 4, clientY: 5 });

  test('copies the text or asks an agent about it', async () => {
    const root = panel();
    const answer = must(root.querySelector('p'));
    select(answer);
    expect(rightClick(answer)).toBe(false);
    await click(item('Copy'));
    expect(page.api.writeClipboard).toHaveBeenCalledWith('the answer');
    rightClick(answer);
    await click(item('Ask an agent'));
    await click(item('Reviewer'));
    expect(opened).toHaveBeenLastCalledWith({ selection: 'the answer', fromSessionId: 's1', profileId: 'a1' });
  });

  test('where no window can ask, only Copy is offered', () => {
    setAskDialogOpener(null);
    const answer = must(panel().querySelector('p'));
    select(answer);
    rightClick(answer);
    expect(labels()).toEqual(['Copy']);
  });

  test('leaves the field’s own menu, an empty selection and a selection outside the panel alone', () => {
    const root = panel();
    const answer = must(root.querySelector('p'));
    expect(rightClick(answer)).toBe(true);
    select(answer);
    expect(rightClick(screen.getByLabelText('box'))).toBe(true);
    const outside = document.body.appendChild(document.createElement('p'));
    outside.textContent = 'elsewhere';
    select(outside);
    expect(rightClick(answer)).toBe(true);
    expect(labels()).toEqual([]);
  });
});

describe('Insert and Copy of a session born from Ask', () => {
  const show = async (copies = true): Promise<void> => {
    render(<AskReturn sessionId="s1" copies={copies} />);
    await flush();
  };

  test('a session not born from Ask, or a failed read, shows nothing', async () => {
    await show();
    expect(screen.queryByRole('button')).toBeNull();
    must(page.api.getAgentAskOrigin).mockRejectedValue(new Error('no'));
    cleanup();
    await show();
    expect(screen.queryByRole('button')).toBeNull();
    must(page.api.getAgentAskOrigin).mockResolvedValue({ error: 'no' });
    cleanup();
    await show();
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('Insert puts the answer in the other session without sending it, says so, then offers it again', async () => {
    vi.useFakeTimers();
    must(page.api.getAgentAskOrigin).mockResolvedValue(origin);
    must(page.api.insertAgentAnswer).mockResolvedValue({ ok: true, text: 'the answer' });
    vi.mocked(holdsChat).mockReturnValue(true);
    await show();
    const button = screen.getByRole('button');
    expect(button.textContent).toBe('Insert in “Fix the login of the shop b…”');
    await click(button);
    expect(page.api.insertAgentAnswer).toHaveBeenCalledWith('s1', 'draft');
    expect(insertFromElsewhere).toHaveBeenCalledWith('from', 'the answer', 'text');
    expect(screen.getByRole('status').textContent).toContain('Put in the other session, not sent');
    await later(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(screen.getByRole('button')).toBeTruthy();
  });

  test('a short title is written whole, and a click does not reach the pane under the button', async () => {
    must(page.api.getAgentAskOrigin).mockResolvedValue({ ...origin, title: 'Login' });
    must(page.api.insertAgentAnswer).mockResolvedValue({ error: 'The session is working.' });
    const under = vi.fn();
    render(
      <div onClick={under}>
        <AskReturn sessionId="s1" />
      </div>,
    );
    await flush();
    await click(screen.getByRole('button', { name: 'Insert in “Login”' }));
    expect(under).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith('The session is working.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('where the answer cannot be inserted it is copied', async () => {
    must(page.api.getAgentAskOrigin).mockResolvedValue({ ...origin, canInsert: false });
    must(page.api.insertAgentAnswer).mockResolvedValue({ ok: true, text: 'copy me' });
    await show();
    await click(screen.getByRole('button', { name: 'Copy answer' }));
    expect(page.api.insertAgentAnswer).toHaveBeenCalledWith('s1', 'copy');
    expect(page.api.writeClipboard).toHaveBeenCalledWith('copy me');
    expect(screen.getByRole('status').textContent).toContain('Copied');
  });

  test('a refused copy writes nothing, and no Copy is offered where it is not wanted', async () => {
    must(page.api.getAgentAskOrigin).mockResolvedValue({ ...origin, canInsert: false });
    must(page.api.insertAgentAnswer).mockResolvedValue({ error: 'No answer yet.' });
    await show();
    await click(screen.getByRole('button'));
    expect(page.api.writeClipboard).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
    await show(false);
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('the origin is read again when the agents change, and an answer for a session left is dropped', async () => {
    const answers: ((value: unknown) => void)[] = [];
    must(page.api.getAgentAskOrigin).mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const view = render(<AskReturn sessionId="s1" />);
    view.rerender(<AskReturn sessionId="s2" />);
    await later(() => answers[0]?.(origin));
    expect(screen.queryByRole('button')).toBeNull();
    await later(() => answers[1]?.({ ...origin, title: 'Two' }));
    expect(screen.getByRole('button').textContent).toBe('Insert in “Two”');
    await later(() => page.emit('onAgentProfilesChanged', null));
    await later(() => answers[2]?.(null));
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('where no window can ask, there is no button', async () => {
    setAskDialogOpener(null);
    must(page.api.getAgentAskOrigin).mockResolvedValue(origin);
    await show();
    expect(screen.queryByRole('button')).toBeNull();
    expect(page.api.getAgentAskOrigin).not.toHaveBeenCalled();
  });
});

describe('the header', () => {
  test('offers Ask on the session in front, never on a shell or with none', async () => {
    render(<AskHeader />);
    expect(screen.queryByRole('button')).toBeNull();
    sessionMap().set('sh', { sessionId: 'sh', type: 'terminal' });
    await later(() => sessionInFront.set('sh'));
    expect(screen.queryByRole('button')).toBeNull();
    await later(() => sessionInFront.set('s1'));
    await click(screen.getByRole('button', { name: /Ask an agent/ }));
    expect(labels()).toContain('Choose another…');
  });

  test('installing puts the dialog behind the calls, Ask on an agent’s page and the button in the header', async () => {
    setAskDialogOpener(null);
    document.body.innerHTML = '<span id="terminal-header-ask"></span>';
    sessionInFront.set('s1');
    await later(() => installAsk());
    expect(canAsk()).toBe(true);
    expect(byId('terminal-header-ask').textContent).toContain('Ask an agent');
    const action = must(agentActions.get().find((one) => one.id === 'ask'));
    action.run(partly<AgentProfile>(agentRow({ id: 'a2' })), document.body);
    expect(openAsk).toHaveBeenCalledWith({ profileId: 'a2' });
    document.body.innerHTML = '';
    expect(() => installAsk()).not.toThrow();
  });
});
