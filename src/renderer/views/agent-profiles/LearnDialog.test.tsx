// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The learn dialog up to the answer: what a question is about, the text shown before it goes, nothing sent before Send,
// a question that was left stopped and its late answer dropped.
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

import { agentRow, agentSession, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { app, sessionMap } from '../../app/shell/state';
import { openLearnDialog, setLearnDialogOpener } from './learn-dialog';
import { learnMenuItems } from './learn-menu';
import { installLearn } from './learn-open';

let page: FakeApi;
let alert: MockInstance;
const openPage = vi.fn();

const preview = (over: Record<string, unknown> = {}) => ({ jobId: 'j1', cli: 'claude', clis: ['claude', 'codex'], account: 'the account work', provider: 'Anthropic', text: 'the whole text', characters: 12000, tokens: 3000, masked: 0, ...over });

test('before the window installs the dialog no menu offers it, and asking does nothing', async () => {
  vi.resetModules();
  const fresh = await import('./learn-dialog');
  const menu = await import('./learn-menu');
  expect(fresh.canLearn()).toBe(false);
  expect(menu.learnMenuItems({ sessionId: 's1' })).toEqual([]);
  expect(() => fresh.openLearnDialog({ mode: 'describe' })).not.toThrow();
});

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop'), project('p2', 'Tidewater API')] };
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow(), agentRow({ id: 'a2', name: 'Writer' }), agentRow({ id: 'a3', name: 'Old', status: 'archived' })]);
  must(page.api.prepareAgentLearn).mockResolvedValue(preview());
  must(page.api.cancelAgentLearn).mockResolvedValue({ ok: true });
  openPage.mockClear();
  installLearn(openPage);
});

afterEach(async () => {
  await act(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
    return Promise.resolve();
  });
  const close = screen.queryByRole('button', { name: 'Close' });
  if (close) await press(close);
  sessionMap().clear();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const flush = (): Promise<void> => act(async () => {});
const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
};
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const select = (label: string): HTMLSelectElement => screen.getByLabelText<HTMLSelectElement>(label);
const options = (label: string): (string | null)[] => [...select(label).options].map((one) => one.textContent);
const change = async (label: string | RegExp, value: string): Promise<void> => {
  await act(() => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    return Promise.resolve();
  });
};
const open = async (request: Parameters<typeof openLearnDialog>[0]): Promise<HTMLElement> => {
  openLearnDialog(request);
  await flush();
  return screen.getByRole('dialog');
};

test('a session’s menu asks about that session and its agent; a terminal has no conversation', async () => {
  expect(learnMenuItems({ sessionId: 's1', type: 'terminal' })).toEqual([]);
  must(learnMenuItems({ sessionId: 's1', agentId: 'a2' })[0]).onClick();
  await flush();
  expect(screen.queryByLabelText('Session')).toBeNull();
  expect(select('For the agent').value).toBe('a2');
  expect(options('For the agent')).toEqual(['Reviewer', 'Writer']);
  await press(button('Continue'));
  expect(page.api.prepareAgentLearn).toHaveBeenCalledWith({ kind: 'session', sessionId: 's1', profileId: 'a2' });
});

test('a session with no agent, or with an archived one, gets the first agent offered', async () => {
  must(learnMenuItems({ sessionId: 's1' })[0]).onClick();
  await flush();
  expect(select('For the agent').value).toBe('a1');
  await open({ mode: 'session', sessionId: 's2', profileId: 'a3' });
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(select('For the agent').value).toBe('a1');
});

test('with no session given it offers those of the agent, then the others of the window', async () => {
  sessionMap().set('s9', { sessionId: 's9', name: 'Named one' });
  sessionMap().set('s8', { sessionId: 's8', summary: 'Summed one' });
  sessionMap().set('s7', { sessionId: 's7' });
  sessionMap().set('t1', { sessionId: 't1', type: 'terminal' });
  sessionMap().set('s1', { sessionId: 's1', name: 'also own' });
  must(page.api.getAgentSessions).mockResolvedValue({ rows: [agentSession(), agentSession({ sessionId: 's2', title: '' })], total: 2 });
  await open({ mode: 'session', profileId: 'a1', what: 'skill' });
  expect(options('Session')).toEqual(['Look at the login', 'New session', 'Named one', 'Summed one', 's7']);
  expect(select('Draft').value).toBe('skill');
  await press(button('Continue'));
  expect(page.api.prepareAgentLearn).toHaveBeenCalledWith({ kind: 'skill', sessionId: 's1', profileId: 'a1' });
  await press(button('Back'));
  await change('Session', 's9');
  await change('For the agent', 'a2');
  await change('Draft', 'session');
  await press(button('Continue'));
  expect(page.api.prepareAgentLearn).toHaveBeenLastCalledWith({ kind: 'session', sessionId: 's9', profileId: 'a2' });
});

test('with no session anywhere there is nothing to continue with, and a refused list offers only the window’s', async () => {
  must(page.api.getAgentSessions).mockResolvedValue({ error: 'locked' });
  await open({ mode: 'session' });
  expect(options('Session')).toEqual([]);
  expect(button('Continue')).toBeDisabled();
});

test('with another agent picked the list of the one before is gone, and so is a session picked from it', async () => {
  sessionMap().set('s9', { sessionId: 's9', name: 'Named one' });
  must(page.api.getAgentSessions).mockResolvedValueOnce({ rows: [agentSession(), agentSession({ sessionId: 's2', title: 'Second' })], total: 2 });
  must(page.api.getAgentSessions).mockReturnValue(new Promise(() => {}));
  await open({ mode: 'session', profileId: 'a1' });
  await change('Session', 's2');
  await change('For the agent', 'a2');
  expect(options('Session')).toEqual(['Named one']);
  await press(button('Continue'));
  expect(page.api.prepareAgentLearn).toHaveBeenLastCalledWith({ kind: 'session', sessionId: 's9', profileId: 'a2' });
});

test('a late list of an agent left behind is dropped', async () => {
  let first: (value: unknown) => void = () => {};
  must(page.api.getAgentSessions).mockReturnValueOnce(new Promise((resolve) => (first = resolve)));
  must(page.api.getAgentSessions).mockResolvedValue({ rows: [agentSession({ sessionId: 'w1', title: 'Of the writer' })], total: 1 });
  await open({ mode: 'session' });
  await change('For the agent', 'a2');
  await act(() => {
    first({ rows: [agentSession({ title: 'Of the reviewer' })], total: 1 });
    return Promise.resolve();
  });
  expect(options('Session')).toEqual(['Of the writer']);
});

test('with no active agent it says to make one, for a session and for lessons', async () => {
  must(page.api.getAgentProfiles).mockResolvedValue([]);
  const dialog = await open({ mode: 'lessons', projectId: 'p1', phaseId: 'f1', phaseTitle: 'Ship it' });
  expect(dialog).toHaveTextContent('Create an agent in the Agents tab first.');
  expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  await open({ mode: 'session' });
  expect(screen.getByRole('dialog')).toHaveTextContent('Create an agent');
});

test('the lessons of a phase go to the agent picked', async () => {
  const dialog = await open({ mode: 'lessons', projectId: 'p1', phaseId: 'f1', phaseTitle: 'Ship it' });
  expect(dialog).toHaveTextContent('The phase “Ship it”');
  await change('For the agent', 'a2');
  await press(button('Continue'));
  expect(page.api.prepareAgentLearn).toHaveBeenCalledWith({ kind: 'lessons', projectId: 'p1', phaseId: 'f1', profileId: 'a2' });
});

test('an agent from a project: the one of the request, else the first, and none means no question', async () => {
  await open({ mode: 'project' });
  expect(select('Project').value).toBe('p1');
  await change('Project', 'p2');
  await press(button('Continue'));
  expect(page.api.prepareAgentLearn).toHaveBeenCalledWith({ kind: 'project', projectId: 'p2' });
  await open({ mode: 'project', projectId: 'p2' });
  expect(select('Project').value).toBe('p2');
  app.cachedProjectTree = { projects: [] };
  await open({ mode: 'project' });
  expect(button('Continue')).toBeDisabled();
});

test('the text is shown before it goes, with who gets it, and nothing is sent until Send', async () => {
  must(page.api.prepareAgentLearn).mockResolvedValue(preview({ masked: 1 }));
  const dialog = await open({ mode: 'tidy', profileId: 'a1' });
  expect(dialog).toHaveTextContent('The entries that are not pinned are sent.');
  await press(button('Continue'));
  expect(page.api.prepareAgentLearn).toHaveBeenCalledWith({ kind: 'tidy', profileId: 'a1' });
  expect(dialog).toHaveTextContent('With the account work. The text goes to Anthropic.');
  expect(dialog).toHaveTextContent('12,000 characters, about 3,000 tokens. 1 secret masked.');
  expect(dialog).toHaveTextContent('the whole text');
  expect(page.api.sendAgentLearn).not.toHaveBeenCalled();
  must(page.api.prepareAgentLearn).mockResolvedValue(preview({ jobId: 'j2', cli: 'codex', provider: 'OpenAI', masked: 1200 }));
  await change('Asked to', 'nothing');
  expect(page.api.prepareAgentLearn).toHaveBeenCalledTimes(1);
  await change('Asked to', 'codex');
  expect(page.api.cancelAgentLearn).toHaveBeenCalledWith('j1');
  expect(page.api.prepareAgentLearn).toHaveBeenLastCalledWith({ kind: 'tidy', profileId: 'a1', cli: 'codex' });
  expect(dialog).toHaveTextContent('1,200 secrets masked.');
  await press(button('Back'));
  expect(page.api.cancelAgentLearn).toHaveBeenLastCalledWith('j2');
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
});

test('a refusal to prepare or to answer is shown and goes back to what is asked', async () => {
  must(page.api.prepareAgentLearn).mockResolvedValueOnce({ error: 'The CLI is missing' });
  await open({ mode: 'tidy', profileId: 'a1' });
  await press(button('Continue'));
  expect(screen.getByRole('alert')).toHaveTextContent('The CLI is missing');
  await press(button('Continue'));
  expect(screen.getByRole('alert', { hidden: true })).not.toBeVisible();
  must(page.api.sendAgentLearn).mockRejectedValue(new Error('It timed out'));
  await press(button('Send'));
  expect(screen.getByRole('alert')).toHaveTextContent('It timed out');
  expect(button('Continue')).toBeInTheDocument();
});

test('Escape while the answer is awaited stops the question, and its answer is dropped', async () => {
  await open({ mode: 'tidy', profileId: 'a1' });
  await press(button('Continue'));
  let answer: (value: unknown) => void = () => {};
  must(page.api.sendAgentLearn).mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await press(button('Send'));
  expect(screen.getByRole('status')).toHaveTextContent('Waiting for the answer…');
  await act(() => {
    fireEvent.keyDown(document, { key: 'a' });
    return Promise.resolve();
  });
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  await act(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
    return Promise.resolve();
  });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(page.api.cancelAgentLearn).toHaveBeenCalledWith('j1');
  await act(() => {
    answer({ kind: 'proposals', profileId: 'a1', items: [], skipped: 0 });
    return Promise.resolve();
  });
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a question left while its text is read is forgotten once main answers, and nothing of it is shown', async () => {
  let answer: (value: unknown) => void = () => {};
  must(page.api.prepareAgentLearn).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await open({ mode: 'tidy', profileId: 'a1' });
  await press(button('Continue'));
  expect(screen.getByRole('status')).toHaveTextContent('Reading what would be sent…');
  await press(button('Cancel'));
  await act(() => {
    answer(preview({ jobId: 'late' }));
    return Promise.resolve();
  });
  expect(page.api.cancelAgentLearn).toHaveBeenCalledWith('late');

  let refused: (value: unknown) => void = () => {};
  must(page.api.prepareAgentLearn).mockReturnValueOnce(new Promise((resolve) => (refused = resolve)));
  must(page.api.cancelAgentLearn).mockClear();
  await open({ mode: 'tidy', profileId: 'a1' });
  await press(button('Continue'));
  await press(button('Cancel'));
  await act(() => {
    refused({ error: 'no' });
    return Promise.resolve();
  });
  expect(page.api.cancelAgentLearn).not.toHaveBeenCalled();
});

test('a dialog that cannot read the agents says why', async () => {
  must(page.api.getAgentProfiles).mockRejectedValue(new Error('The database is locked'));
  openLearnDialog({ mode: 'describe' });
  await flush();
  expect(alert).toHaveBeenCalledWith('The database is locked');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('the description, then its questions answered, make the request of the draft', async () => {
  await open({ mode: 'describe' });
  expect(button('Continue')).toBeDisabled();
  await change('What should the agent do?', 'Review the changes');
  await press(button('Continue'));
  expect(page.api.prepareAgentLearn).toHaveBeenCalledWith({ kind: 'questions', description: 'Review the changes' });
  must(page.api.sendAgentLearn).mockResolvedValue({ kind: 'questions', questions: ['Which language?', 'How strict?'] });
  await press(button('Send'));
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' })).toBeInTheDocument();
  await change('How strict?', 'very');
  await press(button('Continue'));
  expect(page.api.prepareAgentLearn).toHaveBeenLastCalledWith({
    kind: 'draft',
    description: 'Review the changes',
    answers: [
      { question: 'Which language?', answer: '' },
      { question: 'How strict?', answer: 'very' },
    ],
  });
});

test('questions left unanswered go as empty answers', async () => {
  await open({ mode: 'describe' });
  await change('What should the agent do?', 'Review');
  await press(button('Continue'));
  must(page.api.sendAgentLearn).mockResolvedValue({ kind: 'questions', questions: ['Which language?'] });
  await press(button('Send'));
  await press(button('Continue'));
  expect(page.api.prepareAgentLearn).toHaveBeenLastCalledWith({ kind: 'draft', description: 'Review', answers: [{ question: 'Which language?', answer: '' }] });
});

test('a dialog opened by a window with no dialog set does nothing', () => {
  setLearnDialogOpener(() => {});
  expect(() => openLearnDialog({ mode: 'describe' })).not.toThrow();
});
