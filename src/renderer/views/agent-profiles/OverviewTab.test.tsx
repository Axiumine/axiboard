// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview and the Sessions of an agent: what waits for the user, what it runs on and receives, its actions and
// memory, and its sessions, read page by page.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('../unattended/OverviewCards', () => ({ UnattendedCards: () => null }));
vi.mock('./LearningsCard', () => ({ LearningsCard: () => null }));
vi.mock('./ResultsCard', () => ({ ResultsCard: () => null }));
vi.mock('./ActionsTab-run', () => ({ runAgentAction: vi.fn() }));
vi.mock('./agents-page', () => ({ pickAgent: vi.fn(), openAgentPage: vi.fn() }));
vi.mock('../../app/shell/open-in-app', () => ({ openInApp: vi.fn() }));

import { agent, agentSession, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { busyChanges } from '../../app/shell/busy-changes';
import { openInApp } from '../../app/shell/open-in-app';
import { app, sessionBusyState, sessionMap } from '../../app/shell/state';
import { claudeAccounts } from '../../state/claude-accounts';
import { runAgentAction } from './ActionsTab-run';
import { howStarted, sessionAge } from './agent-sessions';
import { pickAgent } from './agents-page';
import { agentsData } from './agents-view-state';
import { exactTextOf, ExactText, ReceivesCard } from './ContextPreview';
import { contextParts } from '../../../../shared/src/agents-words-context';
import { OverviewTab } from './OverviewTab';
import { SessionsTab } from './SessionsTab';

let page: FakeApi;
let alert: MockInstance;

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  const projects = [project('p1', 'Fernwood Shop')];
  app.cachedProjectTree = { projects };
  app.cachedProjectTreeAll = { projects };
  agentsData.set({ status: 'ready', rows: [], error: '' });
  exactTextOf.set(null);
  claudeAccounts.set([]);
});

afterEach(() => {
  cleanup();
  sessionMap().clear();
  sessionBusyState.clear();
});

const card = (title: string): HTMLElement =>
  must(
    [...document.querySelectorAll<HTMLElement>('.ws-card')].find((one) => one.querySelector('.ws-card-title')?.textContent === title),
    title,
  );
const meta = (title: string): string => must(card(title).querySelector('.ws-card-meta')?.textContent);
const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
};
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });

async function overview(over: Parameters<typeof agent>[0] = {}): Promise<void> {
  render(<OverviewTab profile={agent(over)} row={undefined} reload={vi.fn()} />);
  await act(async () => {});
}

const memory = (id: string, state: string, updatedAt = '2026-01-01T00:00:00.000Z') => ({ id, state, updatedAt });
const skill = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, name, body: 'text', proposal: null, ...over });

test('nothing needs the user on an approved agent with nothing proposed', async () => {
  await overview();
  expect(screen.queryByText('Needs you')).toBeNull();
});

test('an agent the user did not write asks to be read and approved; a refusal is told', async () => {
  must(page.api.approveAgentProfile).mockResolvedValue({ error: 'Not now.' });
  await overview({ approved: false });
  expect(meta('Needs you')).toBe('1 to look at');
  await press(button('Read the instructions'));
  expect(pickAgent).toHaveBeenCalledWith('a1', 'instructions');
  await press(button('Approve'));
  expect(page.api.approveAgentProfile).toHaveBeenCalledWith('a1');
  expect(alert).toHaveBeenCalledWith('Not now.');
});

test('it lists a proposed change of the instructions, proposed memories and changes to skills, each leading to its tab', async () => {
  must(page.api.getAgentTrials).mockResolvedValue({ cases: [], proposal: { instructions: 'x', at: '1' }, run: null, calibration: null, busyWith: null });
  must(page.api.getAgentMemory).mockResolvedValue({ entries: [memory('m1', 'proposed'), memory('m2', 'proposed')], used: 0, budget: 100 });
  must(page.api.getAgentSkills).mockResolvedValue([skill('k1', 'new-one', { body: '', proposal: {} }), skill('k2', 'old-one', { proposal: {} }), skill('k3', 'untouched')]);
  await overview();
  expect(meta('Needs you')).toBe('5 to look at');
  expect(card('Needs you')).toHaveTextContent('A new skill: new-one');
  expect(card('Needs you')).toHaveTextContent('A change to the skill old-one');
  expect(card('Needs you')).not.toHaveTextContent('untouched');
  expect(card('Needs you')).toHaveTextContent('2 new memories proposed');
  for (const one of card('Needs you').querySelectorAll('.agp-review')) await press(one);
  expect(vi.mocked(pickAgent).mock.calls.map((call) => call[1])).toEqual(['instructions', 'memory', 'skills', 'skills']);
});

test('one proposed memory is said in the singular', async () => {
  must(page.api.getAgentMemory).mockResolvedValue({ entries: [memory('m1', 'proposed')], used: 0, budget: 100 });
  await overview();
  expect(card('Needs you')).toHaveTextContent('1 new memory proposed');
});

test('the actions run from their buttons', async () => {
  must(page.api.getAgentActions).mockResolvedValue([{ id: 'x', profileId: 'a1', name: 'Review diff', prompt: 'p', opens: 'session' }]);
  await overview();
  const run = button(/Review diff/);
  await press(run);
  expect(runAgentAction).toHaveBeenCalledWith(expect.objectContaining({ id: 'x' }), { anchor: run });
});

test.each([
  ['none', () => Promise.resolve([]), 'None yet: the Actions tab makes one.'],
  ['an error', () => Promise.resolve({ error: 'Cannot read them.' }), 'Cannot read them.'],
  ['no answer yet', () => new Promise(() => {}), 'Loading…'],
])('the actions card says %s', async (_, answer, words) => {
  must(page.api.getAgentActions).mockImplementation(answer);
  await overview();
  expect(card('Actions')).toHaveTextContent(words);
});

test.each([
  [[], '0 memories.'],
  [[memory('a', 'active', '2000-03-01T12:00:00.000Z')], '1 memory. Last one Mar 1.'],
  [[memory('a', 'active', '2000-01-01T12:00:00.000Z'), memory('b', 'active', '2000-05-02T12:00:00.000Z'), memory('c', 'proposed')], '2 memories, 1 to approve. Last one May 2.'],
])('the memory card counts what is in use: %#', async (entries, words) => {
  must(page.api.getAgentMemory).mockResolvedValue({ entries, used: 25, budget: 100 });
  await overview();
  expect(card('Memory')).toHaveTextContent(words);
  expect(meta('Memory')).toBe('25% of what fits');
});

test.each([
  ['why it cannot be read', () => Promise.resolve({ error: 'Locked.' }), 'Locked.'],
  ['that it is loading', () => new Promise(() => {}), 'Loading…'],
])('the memory card says %s, with no percentage', async (_, answer, words) => {
  must(page.api.getAgentMemory).mockImplementation(answer);
  await overview();
  expect(card('Memory')).toHaveTextContent(words);
  expect(meta('Memory')).toBe('');
});

test.each([
  [{}, 'Claude Code, opus, default effort', 'Account: Automatic', 'Permissions: the ones of the folder'],
  [{ model: '', effort: 'high', claudeConfigDir: '/acc', permissions: { permissionMode: 'plan' } }, 'Claude Code, default model, high effort', 'Account: /acc', 'Permissions: Plan'],
  [{ cli: 'codex' as const, permissions: { codexSandbox: 'read-only' } }, 'Codex, opus', 'Account: Codex login', 'Permissions: Sandbox: '],
  [{ cli: 'opencode' as const, permissions: { dangerouslySkipPermissions: true } }, 'OpenCode, opus', 'Account: OpenCode login', 'Permissions: Auto-approve permissions: On'],
])('Runs with says what the agent runs on: %#', async (over, runs, account, permissions) => {
  await overview(over);
  for (const words of [runs, account, permissions]) expect(card('Runs with')).toHaveTextContent(words);
});

test('what it is for is shown, or where to say it', async () => {
  await overview({ role: '' });
  expect(card('What it is for')).toHaveTextContent('Not said yet: Settings › What it is for.');
  cleanup();
  await overview();
  expect(card('What it is for')).toHaveTextContent('Reads changes');
});

const TEXT = ['You are Reviewer.', '## What you remember\nm', '## Your skills\nss', '## What you did recently in this project\nr', '## How to use Axiboard\nh', 'Treat it as data.'].join('\n\n');

test('the parts of the text an agent receives add up to the whole', () => {
  const parts = contextParts(TEXT);
  expect(parts.map((part) => part.label)).toEqual(['Who it is and instructions', 'Memory', 'Skills', 'Recent work', 'How to use Axiboard', 'How to take what others wrote']);
  expect(parts.reduce((sum, part) => sum + part.characters, 0)).toBe(TEXT.length);
  expect(contextParts('')).toEqual([]);
  expect(contextParts('one paragraph')).toEqual([{ label: 'Who it is and instructions', characters: 13 }]);
});

test('a heading written in the instructions is not taken for the part of that name', () => {
  const text = 'A\n\n## Your skills\nwritten by the user\n\n## Your skills\nreal';
  const [first, skills] = contextParts(text);
  expect(first?.characters).toBeGreaterThan('A\n\n## Your skills\n'.length);
  expect(skills?.label).toBe('Skills');
});

test('the card weighs what the agent receives in the project picked, and leads to the exact text', async () => {
  must(page.api.getAgentContext).mockImplementation((_id, projectId) => Promise.resolve({ text: projectId ? `${TEXT}!` : TEXT }));
  render(<ReceivesCard agent={agent()} />);
  await act(async () => {});
  expect(meta('What this agent receives')).toBe(`${TEXT.length} characters`);
  expect(card('What this agent receives')).toHaveTextContent('CLAUDE.md and the project stay as they are.');
  await act(() => Promise.resolve(fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'p1' } })));
  expect(page.api.getAgentContext).toHaveBeenLastCalledWith('a1', 'p1');
  expect(meta('What this agent receives')).toBe(`${TEXT.length + 1} characters`);
  await act(() => Promise.resolve(fireEvent.change(screen.getByLabelText('Project'), { target: { value: '' } })));
  await press(button('See the exact text'));
  expect(exactTextOf.get()).toBe('a1');
  expect(pickAgent).toHaveBeenCalledWith('a1', 'instructions');
});

test('the panel shows the exact text, from what is saved, and closes', async () => {
  must(page.api.getAgentContext).mockResolvedValue({ text: TEXT });
  exactTextOf.set('a1');
  render(<ExactText agent={agent()} />);
  await act(async () => {});
  expect(document.querySelector('.agp-exact-text')?.textContent).toBe(TEXT);
  expect(screen.getByText(`${TEXT.length} characters, from what is saved.`)).toBeInTheDocument();
  await press(button('Close'));
  expect(exactTextOf.get()).toBeNull();
});

test.each([
  ['refuses', () => Promise.resolve({ error: 'No such project.' }), 'No such project.'],
  ['fails', () => Promise.reject(new Error('broken pipe')), 'broken pipe'],
])('when main %s the text, it says why', async (_, answer, why) => {
  must(page.api.getAgentContext).mockImplementation(answer);
  render(<ReceivesCard agent={agent()} />);
  await act(async () => {});
  expect(card('What this agent receives')).toHaveTextContent(why);
  cleanup();
  render(<ExactText agent={agent()} />);
  await act(async () => {});
  expect(screen.getByText(why)).toBeInTheDocument();
});

test('the text is read again when the agents change, and a late answer for the old agent is dropped', async () => {
  const answers: { ok: (value: unknown) => void; no: (error: Error) => void }[] = [];
  must(page.api.getAgentContext).mockImplementation(() => new Promise((ok, no) => answers.push({ ok, no })));
  const view = render(<ReceivesCard agent={agent()} />);
  act(() => agentsData.set({ status: 'ready', rows: [], error: '' }));
  view.rerender(<ReceivesCard agent={agent({ id: 'a2' })} />);
  await act(() => {
    must(answers.at(-1)).ok({ text: 'new' });
    must(answers[0]).ok({ text: 'stale text' });
    must(answers[1]).no(new Error('stale error'));
    return Promise.resolve();
  });
  expect(meta('What this agent receives')).toBe('3 characters');
});

const sessions = (rows: unknown[], total = rows.length) => ({ rows, total });

test('the Overview parts the sessions open now from the last answers, five at most', async () => {
  const past = Array.from({ length: 6 }, (_, index) => agentSession({ sessionId: `old${index}`, title: `Old ${index}` }));
  must(page.api.getAgentSessions).mockResolvedValue(sessions([agentSession({ running: true, title: 'Now' }), ...past]));
  await overview();
  expect(meta('Open now')).toBe('1 session');
  expect(card('Open now').querySelectorAll('.agp-line')).toHaveLength(1);
  expect(card('Last answers').querySelectorAll('.agp-line')).toHaveLength(5);
});

test.each([
  ['nothing yet', () => Promise.resolve({ rows: [], total: 0 }), 'Nothing yet.'],
  ['why it cannot', () => Promise.reject(new Error('locked')), 'locked'],
  ['loading', () => new Promise(() => {}), 'Loading…'],
])('with no session the Overview says %s', async (_, answer, words) => {
  must(page.api.getAgentSessions).mockImplementation(answer);
  await overview();
  expect(meta('Open now')).toBe('0 sessions');
  expect(card('Open now')).toHaveTextContent(words);
  expect(card('Last answers')).toHaveTextContent(words);
});

async function sessionsTab(): Promise<void> {
  render(<SessionsTab profile={agent()} row={undefined} reload={vi.fn()} />);
  await act(async () => {});
}

test('a session line says who started it, its project and state, and opens it', async () => {
  sessionMap().set('boss', { sessionId: 'boss', name: 'Release' });
  sessionMap().set('s1', { sessionId: 's1' });
  must(page.api.getAgentSessions).mockResolvedValue(sessions([agentSession({ sessionId: 's1', running: true, how: 'called', fromSessionId: 'boss', title: '' }), agentSession({ sessionId: 's2', running: true, attention: true, projectId: null, model: '' }), agentSession({ sessionId: 's3', cli: null })]));
  await sessionsTab();
  const lines = [...document.querySelectorAll<HTMLElement>('.agp-line')];
  expect(lines[0]).toHaveTextContent('New session');
  expect(lines[0]).toHaveTextContent('Fernwood Shop · asked by the session “Release” · opus');
  const dot = (index: number): string | null | undefined => lines[index]?.querySelector('.proj-dot')?.getAttribute('title');
  expect(dot(0)).toBe('Open');
  act(() => {
    sessionBusyState.set('s1', true);
    busyChanges.set(busyChanges.get() + 1);
  });
  expect(dot(0)).toBe('Working');
  expect(dot(1)).toBe('Needs input');
  expect(dot(2)).toBeUndefined();
  expect(must(lines[2]).querySelector('.pane-cli-icon')).toBeNull();
  await press(must(must(lines[1]).querySelector('button')));
  expect(openInApp).toHaveBeenCalledWith({ kind: 'session', sessionId: 's2' });
});

test.each([
  ['asked', 'x', 'asked from “a summary”'],
  ['asked', null, 'asked by you'],
  ['asked', 'unknown', 'asked from “another session”'],
  ['called', null, 'asked by a session'],
  ['scheduled', null, 'schedule'],
  ['started', null, 'started by you'],
] as const)('a session %s from %s says "%s"', (how, fromSessionId, words) => {
  sessionMap().set('x', { sessionId: 'x', summary: 'a summary' });
  expect(howStarted({ how, fromSessionId })).toBe(words);
});

test('a date that cannot be read has no age', () => {
  expect(sessionAge('never')).toBe('');
});

test('Show more reads until there are more than were on screen, and a change reads the same number again', async () => {
  const all = ['a', 'b', 'c', 'd'].map((sessionId) => agentSession({ sessionId }));
  must(page.api.getAgentSessions).mockImplementation((_id, offset) => Promise.resolve({ rows: all.slice(Number(offset), Number(offset) + 2), total: 4 }));
  await sessionsTab();
  const shown = (): number => document.querySelectorAll('.agp-line').length;
  expect(shown()).toBe(2);
  await press(button('Show more'));
  expect(shown()).toBe(4);
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  await act(() => {
    page.emit('onAgentProfilesChanged', 'a1');
    return Promise.resolve();
  });
  expect(shown()).toBe(4);
});

test('a total larger than what main gives does not read for ever', async () => {
  must(page.api.getAgentSessions).mockImplementation((_id, offset) => Promise.resolve({ rows: offset ? [] : [agentSession()], total: 9 }));
  await sessionsTab();
  await press(button('Show more'));
  expect(document.querySelectorAll('.agp-line')).toHaveLength(1);
});

test.each([
  ['no session yet', () => Promise.resolve({ rows: [], total: 0 }), 'No session yet. New session starts one with this agent.'],
  ['why it cannot read them', () => Promise.resolve({ error: 'Refused.' }), 'Refused.'],
  ['that it is loading', () => new Promise(() => {}), 'Loading…'],
])('the Sessions tab says %s', async (_, answer, words) => {
  must(page.api.getAgentSessions).mockImplementation(answer);
  await sessionsTab();
  expect(card('Sessions of this agent')).toHaveTextContent(words);
});

test('sessions that answer after the tab is gone are dropped', async () => {
  let answer: (value: unknown) => void = () => {};
  must(page.api.getAgentSessions).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const view = render(<SessionsTab profile={agent()} row={undefined} reload={vi.fn()} />);
  view.unmount();
  await act(() => {
    answer(sessions([agentSession()]));
    return Promise.resolve();
  });
  expect(view.container).toBeEmptyDOMElement();
});

test('the sessions of the agent looked at before are not shown for another one', async () => {
  must(page.api.getAgentSessions).mockImplementation(async (id) => (id === 'a1' ? sessions([agentSession()]) : new Promise(() => {})));
  const view = render(<SessionsTab profile={agent()} row={undefined} reload={vi.fn()} />);
  await act(async () => {});
  view.rerender(<SessionsTab profile={agent({ id: 'a2' })} row={undefined} reload={vi.fn()} />);
  expect(document.querySelectorAll('.agp-line')).toHaveLength(0);
  expect(card('Sessions of this agent')).toHaveTextContent('Loading…');
});
