// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets that change something: what is asked of the main process, what the user reads when it says no,
// and the sources that are read again, before the button is free.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { alerts, api, at, confirms, later, OTHER, openPage, page, press, PROJECT, readAgain, settled, SOURCES } from '../../../../testing/overview-actions-world';
import type { SourceName } from '../../../../shared/src/overview/sources';
import type { Action } from '../../../../shared/src/overview/types';
import { RESTART_QUESTION } from '../../../../shared/src/overview/widgets/preload';

const said = (): unknown[] => alerts.mock.calls.map(([text]) => text);

beforeEach(() => {
  openPage();
});

const OK = { ok: true };
const TASK = { op: 'task', folder: '/work/shop', name: 'dev', startedAt: 5 } as const;

/** An action, the call it makes, and the sources that are read again after it. */
const DONE: [string, Action, string, unknown, unknown[], readonly SourceName[]][] = [
  ['ticks an item', { op: 'set-plan-item', id: 'i1', done: true }, 'applyPlanOps', OK, ['p1', [{ op: 'set_done', id: 'i1', done: true }]], ['plan']],
  ['adds a todo', { op: 'add-todo', text: 'Call the bank' }, 'applyPlanOps', OK, ['p1', [{ op: 'add_todo', text: 'Call the bank' }]], ['plan']],
  ['answers a question', { op: 'answer-confirmation', id: 'q1', yes: false }, 'answerConfirmation', OK, ['q1', false], SOURCES],
  ['allows what a session asks', { op: 'answer-permission', sessionId: 's1', callId: 'c1', yes: true }, 'answerPermission', OK, ['s1', 'c1', true], SOURCES],
  ['pauses the factory', { op: 'factory', do: 'pause' }, 'factoryAction', OK, ['p1', { op: 'pause', on: true }], SOURCES],
  ['resumes the factory', { op: 'factory', do: 'resume' }, 'factoryAction', OK, ['p1', { op: 'pause', on: false }], SOURCES],
  ['approves a spec', { op: 'factory', do: 'approve-spec', jobId: 'j1' }, 'factoryAction', OK, ['p1', { op: 'job', jobId: 'j1', action: { op: 'approve-spec' } }], SOURCES],
  ['retries an entry of the queue', { op: 'queue', do: 'retry', entryId: 'e1' }, 'mergeQueueAction', {}, ['p1', { op: 'retry', entryId: 'e1' }], SOURCES],
  ['brings a session back', { op: 'bring-back', id: 's1' }, 'setSessionLater', OK, ['s1', null], []],
  ['undoes a change', { op: 'undo-change', sessionId: 's1', changeId: 4 }, 'undoSessionChange', OK, ['s1', 4], []],
  ['indexes a folder', { op: 'index-folder', folder: '/work/shop' }, 'knowledgeIndex', OK, ['p1', '/work/shop', {}], ['graphs']],
  ['stops a task', { ...TASK, do: 'stop' }, 'stopTask', OK, ['/work/shop', 'dev', 5], []],
  ['starts a task', { ...TASK, do: 'start' }, 'startTask', { running: true }, ['/work/shop', 'dev'], []],
  ['restarts a task', { ...TASK, do: 'restart' }, 'restartTask', { running: true }, ['/work/shop', 'dev', 5], []],
];

describe('a change', () => {
  test.each(DONE)('%s', async (...[, action, name, answer, args, sources]) => {
    openPage({ [name]: answer, getTaskRun: { running: false } });
    expect(await press(action)).toBe(true);
    expect(api[name]).toHaveBeenCalledExactlyOnceWith(...args);
    expect(readAgain()).toEqual(sources);
    expect(said()).toEqual([]);
  });

  test.each(DONE)('that fails (%s) says why, wherever the user is', async (_, action, name) => {
    // What was pressed was to be done, not opened: a user who left thinks it was.
    openPage({ [name]: new Error('The disk is full.') });
    page.loadProjectPlan.mockResolvedValue({ data: null, error: null });
    const done = press(action);
    at.selected = OTHER;
    expect(await done).toBe(false);
    expect(said()).toEqual(['The disk is full.']);
  });

  test('is of the project of its widget, also with another one on screen', async () => {
    openPage({ applyPlanOps: OK });
    await press({ op: 'add-todo', text: 'Write' }, { project: OTHER });
    expect(api['applyPlanOps']).toHaveBeenCalledExactlyOnceWith('p2', [{ op: 'add_todo', text: 'Write' }]);
    expect(api['readOverviewSource']).toHaveBeenCalledExactlyOnceWith('p2', 'plan', { force: true });
  });

  test('ends when what it changed is on screen', async () => {
    openPage({ applyPlanOps: OK });
    const { answer } = later('readOverviewSource');
    const ended = vi.fn();
    void press({ op: 'set-plan-item', id: 'i1', done: true }).then(ended);
    await settled();
    expect(ended).not.toHaveBeenCalled();
    answer({ state: 'ready', value: {}, readAt: 1 });
    await settled();
    expect(ended).toHaveBeenCalledExactlyOnceWith(true);
  });
});

describe('a refusal', () => {
  test.each<[string, Action, string, unknown, string, readonly SourceName[]]>([
    // What the row was about is gone: the row is an old one, and is read again.
    ['of a question that has its answer', { op: 'answer-confirmation', id: 'q1', yes: true }, 'answerConfirmation', { ok: false }, 'This question is no longer open.', SOURCES],
    ['of a permission that has its answer', { op: 'answer-permission', sessionId: 's1', callId: 'c1', yes: true }, 'answerPermission', { error: 'It does not ask this any more.' }, 'It does not ask this any more.', SOURCES],
    ['of the queue', { op: 'queue', do: 'retry', entryId: 'e1' }, 'mergeQueueAction', { error: 'This commit has gone on.' }, 'This commit has gone on.', SOURCES],
    ['of a run that ended, to stop', { ...TASK, do: 'stop' }, 'stopTask', { ok: false, code: 'other-run' }, 'This run has already ended.', SOURCES],
    ['of a run that ended, to restart', { ...TASK, do: 'restart' }, 'restartTask', { code: 'other-run' }, 'This run has already ended.', SOURCES],
    // Anything else leaves the widget as it is.
    ['of the factory', { op: 'factory', do: 'pause' }, 'factoryAction', { error: 'It is off.' }, 'It is off.', []],
    ['of a spec without a job', { op: 'factory', do: 'approve-spec' }, 'factoryAction', OK, 'This job is no longer there.', []],
    ['with no reason', { op: 'bring-back', id: 's1' }, 'setSessionLater', { ok: false }, 'It could not be done.', []],
    ['with an error that is no text', { op: 'undo-change', sessionId: 's1', changeId: 4 }, 'undoSessionChange', { error: { at: 1 } }, 'It could not be done.', []],
    ['of a task to stop', { ...TASK, do: 'stop' }, 'stopTask', { ok: false }, 'The task did not stop.', []],
    ['of a task to start', { ...TASK, do: 'start' }, 'startTask', { running: false, error: 'No such script' }, 'No such script', []],
    ['of a task that answers nothing', { ...TASK, do: 'start' }, 'startTask', null, 'The task did not start.', []],
    ['to index', { op: 'index-folder', folder: '/work/shop' }, 'knowledgeIndex', { ok: false }, 'Indexing did not start.', []],
    ['to review', { op: 'review-activity' }, 'reviewActivity', { ok: false }, 'The review could not start.', []],
    ['to add a todo', { op: 'add-todo', text: 'Call' }, 'applyPlanOps', { ok: false, error: 'The plan is locked.' }, 'The plan is locked.', []],
  ])('%s is said', async (...[, action, name, answer, words, sources]) => {
    openPage({ [name]: answer });
    expect(await press(action)).toBe(false);
    expect(said()).toEqual([words]);
    expect(readAgain()).toEqual(sources);
  });

  test('of a tick says whether the item is gone, or why it could not be ticked', async () => {
    openPage({ applyPlanOps: { ok: false, error: 'No item i1' } });
    const plan = (id: string): object => ({ data: { plan: { phases: [{ id: 'f1', items: [{ id, done: false }] }] }, todos: [] }, error: null });
    page.loadProjectPlan.mockResolvedValue(plan('i2'));
    const action: Action = { op: 'set-plan-item', id: 'i1', done: true };
    expect(await press(action)).toBe(false);
    page.loadProjectPlan.mockResolvedValue(plan('i1'));
    expect(await press(action)).toBe(false);
    page.loadProjectPlan.mockResolvedValue({ data: null, error: 'busy' });
    expect(await press(action)).toBe(false);
    expect(said()).toEqual(['This item is no longer in the plan.', 'No item i1', 'No item i1']);
    expect(readAgain()).toEqual(SOURCES);
  });
});

describe('a task', () => {
  test('shows its output, and what it is after each change', async () => {
    await press({ ...TASK, do: 'log' });
    expect(page.showTaskLog).toHaveBeenCalledExactlyOnceWith('/work/shop', 'dev');
    openPage({ stopTask: OK, getTaskRun: { running: false, code: 0 }, startTask: { running: true, pid: 7, error: 'an old one' } });
    await press({ ...TASK, do: 'stop' });
    expect(page.applyTaskRun).toHaveBeenLastCalledWith({ running: false, code: 0 });
    // It runs: what was wrong before is over.
    expect(await press({ ...TASK, do: 'start' })).toBe(true);
    expect(page.applyTaskRun).toHaveBeenLastCalledWith({ running: true, pid: 7, error: 'an old one' });
  });
});

describe('a session to restart', () => {
  const restart = (busy = false): Promise<boolean> => press({ op: 'restart-session', id: 's1', busy });

  test('that is still is restarted without a question', async () => {
    openPage({ getSessionStates: [{ sessionId: 's1' }, { sessionId: 's2', busy: true }] });
    page.restartSession.mockResolvedValue(OK);
    expect(await restart()).toBe(true);
    expect(confirms).not.toHaveBeenCalled();
    expect(page.restartSession).toHaveBeenCalledExactlyOnceWith('s1');
    expect(readAgain()).toEqual(SOURCES);
    openPage({ getSessionStates: undefined });
    page.restartSession.mockResolvedValue(OK);
    expect(await restart()).toBe(true);
  });

  test.each([{ busy: true }, { subagents: 2 }])('that began to work since (%o) is asked about', async (state) => {
    openPage({ getSessionStates: [{ sessionId: 's1', ...state }] });
    page.restartSession.mockResolvedValue(OK);
    confirms.mockReturnValue(false);
    await restart();
    expect(confirms).toHaveBeenCalledExactlyOnceWith(RESTART_QUESTION);
    expect(page.restartSession).not.toHaveBeenCalled();
    confirms.mockReturnValue(true);
    await restart();
    expect(page.restartSession).toHaveBeenCalledOnce();
  });

  test('that was working when its row was drawn was asked about at the press', async () => {
    page.restartSession.mockResolvedValue(OK);
    openPage({ getSessionStates: [{ sessionId: 's1', busy: true }] });
    page.restartSession.mockResolvedValue(OK);
    await restart(true);
    expect(api['getSessionStates']).not.toHaveBeenCalled();
    expect(confirms).not.toHaveBeenCalled();
    expect(page.restartSession).toHaveBeenCalledOnce();
  });

  test('that is over, or cannot be restarted, is said', async () => {
    openPage({ getSessionStates: [] });
    page.restartSession.mockResolvedValue({ ok: false, error: 'It cannot be restarted.' });
    expect(await restart()).toBe(false);
    expect(readAgain()).toEqual([]);
    page.restartSession.mockResolvedValue({ ok: false, error: 'This session is over.', isOver: true });
    expect(await restart()).toBe(false);
    expect(readAgain()).toEqual(SOURCES);
    expect(said()).toEqual(['It cannot be restarted.', 'This session is over.']);
  });
});

test('a review shows its session only to who is still there', async () => {
  openPage({ reviewActivity: { ok: true, sessionId: 's9' } });
  expect(await press({ op: 'review-activity' })).toBe(true);
  expect(page.openStartedSession).toHaveBeenCalledExactlyOnceWith('s9');
  expect(readAgain()).toEqual(SOURCES);
  openPage({});
  const { answer } = later('reviewActivity');
  const done = press({ op: 'review-activity' });
  at.selected = OTHER;
  answer({ ok: true, sessionId: 's9' });
  // It started all the same.
  expect(await done).toBe(true);
  expect(page.openStartedSession).not.toHaveBeenCalled();
  expect(readAgain()).toEqual(SOURCES);
});

test('sources are read again when a widget asks', async () => {
  expect(await press({ op: 'read-again', sources: ['git', 'plan'] })).toBe(true);
  expect(readAgain()).toEqual(['git', 'plan']);
  expect(api['readOverviewSource']).toHaveBeenCalledWith(PROJECT.id, 'git', { force: true });
});
