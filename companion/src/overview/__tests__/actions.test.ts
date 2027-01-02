// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { ProjectPlan } from '@/projects/model';
import { ConnectionError, TimeoutError } from '@/remote/client';
import type { Action } from '@axiboard/shared/overview/types';
import type { ActionOrigin } from '../action-run';
import { runAction } from '../actions';
import { readSourcesAgain } from '../queries';
import { computer, useConnection } from '../testing/fake-connection';
import { hearAlerts, pageOf } from '../testing/page';

const mockPush = jest.fn<(where: unknown) => void>();

jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));
jest.mock('expo-router', () => ({ router: { push: (where: unknown) => mockPush(where) } }));
// The modules the openers come from draw with these, whose native part a test does not have.
jest.mock('react-native-webview', () => ({ WebView: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/components/chat/ImageViewer', () => ({ ImageViewer: () => null, openImageViewer: () => {} }));
jest.mock('@/components/project/SwipeTabs', () => ({}));

let alerts: ReturnType<typeof hearAlerts>;

const run = (action: Action, origin: Partial<ActionOrigin> = {}) => runAction(pageOf(), action, { sources: ['waiting'], ...origin });

/** The calls that change something, in their order, and which sources were read after them. */
const calls = () => computer.asked.filter(({ method }) => method !== 'read-overview-source').map(({ method, params }) => [method, ...params]);
const readAgain = () => computer.callsOf('read-overview-source').map(([projectId, name, options]) => [projectId, name, options]);
const forced = (...names: string[]) => names.map((name) => ['p', name, { force: true }]);

beforeEach(() => {
  computer.reset();
  computer.changes();
  computer.answers({ 'read-overview-source': () => ({ state: 'ready', value: {}, readAt: Date.now() }) });
  mockPush.mockReset();
  alerts = hearAlerts();
});

afterEach(() => {
  jest.restoreAllMocks();
});

const TASK = { folder: '/work/shop', name: 'dev' };

describe('what each action changes on the computer', () => {
  const ok = { ok: true };
  const cases: [Action, unknown[][], string[]][] = [
    [{ op: 'set-plan-item', id: 'i1', done: true }, [['apply-plan-ops', 'p', [{ op: 'set_done', id: 'i1', done: true }]]], ['plan']],
    [{ op: 'set-plan-item', id: 'i1', done: false }, [['apply-plan-ops', 'p', [{ op: 'set_done', id: 'i1', done: false }]]], ['plan']],
    [{ op: 'add-todo', text: 'Write the guide' }, [['apply-plan-ops', 'p', [{ op: 'add_todo', text: 'Write the guide' }]]], ['plan']],
    [{ op: 'task', do: 'start', ...TASK }, [['start-task', '/work/shop', 'dev']], []],
    [{ op: 'task', do: 'stop', ...TASK, startedAt: 5 }, [['stop-task', '/work/shop', 'dev', 5]], []],
    [{ op: 'task', do: 'restart', ...TASK, startedAt: 5 }, [['restart-task', '/work/shop', 'dev', 5]], []],
    [{ op: 'answer-confirmation', id: 'c1', yes: true }, [['answer-confirmation', 'c1', true]], ['waiting']],
    [{ op: 'answer-confirmation', id: 'c1', yes: false }, [['answer-confirmation', 'c1', false]], ['waiting']],
    [{ op: 'answer-permission', sessionId: 's1', callId: 'c1', yes: false }, [['answer-permission', 's1', 'c1', false]], ['waiting']],
    [{ op: 'queue', do: 'retry', entryId: 'q1' }, [['merge-queue-action', 'p', { op: 'retry', entryId: 'q1' }]], ['waiting']],
    [{ op: 'queue', do: 'start-fixer', entryId: 'q1' }, [['merge-queue-action', 'p', { op: 'start-fixer', entryId: 'q1' }]], ['waiting']],
    [{ op: 'factory', do: 'approve-spec', jobId: 'j1' }, [['factory-action', 'p', { op: 'job', jobId: 'j1', action: { op: 'approve-spec' } }]], ['waiting']],
    [{ op: 'factory', do: 'pause' }, [['factory-action', 'p', { op: 'pause', on: true }]], ['waiting']],
    [{ op: 'factory', do: 'resume' }, [['factory-action', 'p', { op: 'pause', on: false }]], ['waiting']],
    [{ op: 'index-folder', folder: '/work/api' }, [['knowledge-index', 'p', '/work/api', {}]], ['graphs']],
    [{ op: 'bring-back', id: 's1' }, [['set-session-later', 's1', null]], []],
    [{ op: 'undo-change', sessionId: 's1', changeId: 4 }, [['undo-session-change', 's1', 4]], []],
    [{ op: 'read-again', sources: ['pulls', 'runs'] }, [], ['pulls', 'runs']],
  ];

  it.each(cases)('%j', async (action, changes, sources) => {
    for (const [method] of changes) computer.answers({ [method as string]: () => ok });
    expect(await run(action)).toBe(true);
    expect(calls()).toEqual(changes);
    expect(readAgain()).toEqual(forced(...sources));
    expect(alerts.told).toEqual([]);
  });

  it.each(cases.filter(([, changes]) => changes.length))('says why when the computer does not: %j', async (action, [change]) => {
    const [method] = change as [string];
    computer.answers({
      [method]: () => {
        throw new ConnectionError('The connection was lost');
      },
      'get-project-plan': () => {
        throw new ConnectionError('The connection was lost');
      },
    });
    expect(await run(action)).toBe(false);
    expect(alerts.texts()).toEqual(['That did not work: The connection was lost']);
    // What is on screen may still be right: nothing is read again.
    expect(readAgain()).toEqual([]);
  });

  it('gives the slow ones their time', async () => {
    computer.answers({ 'start-task': () => ok, 'merge-queue-action': () => ok });
    await run({ op: 'task', do: 'start', ...TASK });
    await run({ op: 'queue', do: 'retry', entryId: 'q1' });
    expect(computer.asked.filter(({ method }) => method !== 'read-overview-source').map(({ timeoutMs }) => timeoutMs)).toEqual([60_000, 120_000]);
    computer.answers({
      'start-task': () => {
        throw new TimeoutError('start-task timed out');
      },
    });
    expect(await run({ op: 'task', do: 'start', ...TASK })).toBe(false);
    expect(alerts.texts()).toEqual(['That did not work: The computer took too long to answer.']);
  });

  it('opens the log of a task', async () => {
    expect(await run({ op: 'task', do: 'log', ...TASK })).toBe(true);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/task-log', params: { projectPath: '/work/shop', label: 'dev' } });
    expect(computer.asked).toEqual([]);
  });
});

describe('what is not there any more', () => {
  const planWith = (...ids: string[]) => ({ plan: { phases: [{ id: 'f', items: ids.map((id) => ({ id })) }] }, todos: [] }) as unknown as ProjectPlan;

  it('is said, and the widget is read again', async () => {
    const cases: [Action, string, () => unknown, string][] = [
      [{ op: 'answer-confirmation', id: 'c1', yes: true }, 'answer-confirmation', () => ({ ok: false }), 'This question is no longer open.'],
      [{ op: 'answer-permission', sessionId: 's1', callId: 'c1', yes: true }, 'answer-permission', () => ({ error: 'It does not ask this any more.' }), 'It does not ask this any more.'],
      [{ op: 'task', do: 'stop', ...TASK, startedAt: 5 }, 'stop-task', () => ({ error: 'Another run', code: 'other-run' }), 'This run has already ended.'],
      [{ op: 'task', do: 'restart', ...TASK, startedAt: 5 }, 'restart-task', () => ({ error: 'Another run', code: 'other-run' }), 'This run has already ended.'],
      [{ op: 'queue', do: 'retry', entryId: 'q1' }, 'merge-queue-action', () => ({ error: 'This branch is not blocked any more.' }), 'This branch is not blocked any more.'],
    ];
    for (const [action, method, answer, text] of cases) {
      computer.asked = [];
      computer.answers({ [method]: answer });
      expect([action, await run(action)]).toEqual([action, false]);
      expect(alerts.texts().at(-1)).toBe(`That did not work: ${text}`);
      expect(readAgain()).toEqual(forced('waiting'));
    }
  });

  it('is told apart from a change the computer refused, for an item of the plan', async () => {
    const refuse = () => ({ error: 'No entry i1' });
    computer.answers({ 'apply-plan-ops': refuse, 'get-project-plan': () => planWith('i2') });
    expect(await run({ op: 'set-plan-item', id: 'i1', done: true }, { sources: ['plan'] })).toBe(false);
    expect(alerts.texts()).toEqual(['That did not work: This item is no longer in the plan.']);
    expect(readAgain()).toEqual(forced('plan'));

    computer.asked = [];
    computer.answers({ 'get-project-plan': () => planWith('i1') });
    expect(await run({ op: 'set-plan-item', id: 'i1', done: true }, { sources: ['plan'] })).toBe(false);
    expect(alerts.texts().at(-1)).toBe('That did not work: No entry i1');
    expect(readAgain()).toEqual([]);
  });

  it('is a job of the factory with no name', async () => {
    expect(await run({ op: 'factory', do: 'approve-spec' })).toBe(false);
    expect(calls()).toEqual([]);
    expect(alerts.texts()).toEqual(['That did not work: This job is no longer there.']);
  });
});

it('takes a task that runs already for started, and one that gives no answer for not', async () => {
  computer.answers({ 'start-task': () => ({ error: 'It runs already', running: true }) });
  expect(await run({ op: 'task', do: 'start', ...TASK })).toBe(true);
  computer.answers({ 'start-task': () => null, 'stop-task': () => null });
  expect(await run({ op: 'task', do: 'start', ...TASK })).toBe(false);
  expect(await run({ op: 'task', do: 'stop', ...TASK, startedAt: 1 })).toBe(false);
  expect(alerts.texts()).toEqual(['That did not work: The task did not start.', 'That did not work: The task did not stop.']);
});

describe('the question before an action', () => {
  const UNDO: Action = { op: 'undo-change', sessionId: 's1', changeId: 4 };
  const origin = { confirm: 'Undo this change?\nThe file goes back.\nIt cannot be redone.', label: 'Undo' };

  it('has the first line of its text as the title, and the words of the button', async () => {
    computer.answers({ 'undo-session-change': () => ({ ok: true }) });
    const isDone = run(UNDO, origin);
    expect(alerts.told[0]).toMatchObject({ title: 'Undo this change?', message: 'The file goes back.\nIt cannot be redone.' });
    expect(alerts.buttons()).toEqual(['Cancel', 'Undo']);
    expect(calls()).toEqual([]);
    alerts.press('Undo');
    expect(await isDone).toBe(true);
    expect(calls()).toEqual([['undo-session-change', 's1', 4]]);
  });

  it('does nothing when it is cancelled or closed', async () => {
    for (const close of [() => alerts.press('Cancel'), () => alerts.dismiss()]) {
      const isDone = run(UNDO, origin);
      close();
      expect(await isDone).toBe(false);
    }
    expect(computer.asked).toEqual([]);
    expect(alerts.told).toHaveLength(2);
  });
});

describe('restarting a session', () => {
  let running: string[];
  const RESTART: Action = { op: 'restart-session', id: 's1', busy: false };

  beforeEach(() => {
    jest.useFakeTimers();
    running = ['s1'];
    computer.answers({
      'get-active-sessions': () => running,
      'stop-session': () => {
        running = [];
        return { ok: true };
      },
      'launch-session': () => ({ sessionId: 's1' }),
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('stops it, waits for its end and resumes it, once for two presses', async () => {
    computer.answers({
      'stop-session': () => {
        setTimeout(() => {
          running = [];
        }, 900);
        return { ok: true };
      },
    });
    const both = Promise.all([run(RESTART), run(RESTART)]);
    await jest.advanceTimersByTimeAsync(600);
    expect(computer.callsOf('launch-session')).toEqual([]);
    await jest.advanceTimersByTimeAsync(1000);
    expect(await both).toEqual([true, true]);
    expect(computer.callsOf('stop-session')).toEqual([['s1']]);
    expect(computer.callsOf('launch-session')).toEqual([[{ mode: 'resume', sessionId: 's1' }]]);
    expect(readAgain()).toContainEqual(['p', 'waiting', { force: true }]);
    expect(alerts.told).toEqual([]);
  });

  it('asks first when it began to work since its row was drawn', async () => {
    for (const live of [{ busy: true }, { subagents: 2 }]) {
      useConnection.setState({ live: { s1: live } });
      const isDone = run(RESTART);
      expect(alerts.told.at(-1)?.title).toBe('This session is working. Restart it anyway?');
      alerts.press('Cancel');
      await isDone;
    }
    expect(computer.asked).toEqual([]);
    const isDone = run(RESTART);
    alerts.press('Restart');
    expect(await isDone).toBe(true);
    expect(computer.callsOf('launch-session')).toHaveLength(1);
    // The question of one that worked already was that of its button.
    running = ['s1'];
    expect(await run({ ...RESTART, busy: true })).toBe(true);
    expect(alerts.told).toHaveLength(3);
  });

  it('says that it is over, and that it did not stop or did not start again', async () => {
    running = [];
    expect(await run(RESTART)).toBe(false);
    expect(alerts.texts().at(-1)).toBe('That did not work: This session is not running any more.');
    expect(readAgain()).toEqual(forced('waiting'));
    expect(computer.callsOf('stop-session')).toEqual([]);

    // It would be stopped and lost.
    running = ['new'];
    expect(await run({ ...RESTART, id: 'new' })).toBe(false);
    expect(alerts.texts().at(-1)).toContain('no conversation to go back to yet');
    expect(computer.callsOf('stop-session')).toEqual([]);
    // A newer computer does it all, with what the session was started with.
    const { status } = useConnection.getState();
    computer.offers('start-session-again');
    computer.answers({ 'start-session-again': () => ({ sessionId: 'new' }) });
    expect(await run({ ...RESTART, id: 'new' })).toBe(true);
    computer.answers({ 'start-session-again': () => ({ error: 'It is not responding.' }) });
    expect(await run({ ...RESTART, id: 'new' })).toBe(false);
    expect(alerts.texts().at(-1)).toBe('That did not work: It is not responding.');
    expect([computer.callsOf('start-session-again'), computer.callsOf('stop-session')]).toEqual([[['new'], ['new']], []]);
    useConnection.setState({ status });

    running = ['s1'];
    computer.answers({ 'stop-session': () => ({ ok: true }) });
    const isDone = run(RESTART);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(await isDone).toBe(false);
    expect(alerts.texts().at(-1)).toBe('That did not work: The session did not stop, so it was not resumed.');
    expect(computer.callsOf('launch-session')).toEqual([]);

    computer.answers({
      'stop-session': () => {
        running = [];
        return { ok: true };
      },
      'launch-session': () => {
        throw new ConnectionError('The connection was lost');
      },
    });
    expect(await run(RESTART)).toBe(false);
    expect(alerts.texts().at(-1)).toBe('That did not work: The session stopped, and did not start again: The connection was lost\n\nOpen it to try again.');
  });
});

it('never rejects, and shows what was read before for a source that cannot be read again', async () => {
  computer.answers({
    'read-overview-source': () => {
      throw new Error('busy');
    },
  });
  await readSourcesAgain('p', ['waiting']);
  expect(await run({ op: 'read-again', sources: ['waiting'] })).toBe(true);
  expect(alerts.told).toEqual([]);
});
