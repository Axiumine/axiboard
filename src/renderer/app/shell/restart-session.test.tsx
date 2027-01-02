// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session restarted (restart-session.ts): stopped, waited for, and resumed where it was on screen, so that nothing of
// what the user is looking at changes place. The terminals and the opening of a session are doubles; the shell's state,
// the marks of the sessions being restarted and the page are the real ones.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { terminalEntry } from '../../../../testing/apptest-entry';
import { setApi } from '../../../../testing/apptest-window';
import { byId, callsOf, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

const doubles = vi.hoisted(() => ({
  destroySession: vi.fn(),
  showSession: vi.fn(),
  alertOnTarget: vi.fn(),
  tellStartFailed: vi.fn(),
  popOutSession: vi.fn(),
  sessionToOpen: vi.fn(),
  openSession: vi.fn(),
  unarchiveSessionBeforeOpen: vi.fn(),
}));
vi.mock('../../terminal/terminal-manager', () => ({ destroySession: doubles.destroySession, showSession: doubles.showSession }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: doubles.alertOnTarget }));
vi.mock('../../views/dialogs/session-launch', () => ({ tellStartFailed: doubles.tellStartFailed }));
vi.mock('../../views/project-page/project-window', async () => ({ projectWindow: (await import('./window-mode')).projectWindow }));
vi.mock('../../views/session-window/host', () => ({ popOutSession: doubles.popOutSession }));
vi.mock('../../views/session-window/session-window', () => ({ sessionToOpen: doubles.sessionToOpen }));
vi.mock('./open-session', () => ({ openSession: doubles.openSession, unarchiveSessionBeforeOpen: doubles.unarchiveSessionBeforeOpen }));

import { restartForWindow, restartSession } from './restart-session';
import { isRestarting } from '../../../common/restarting';
import { app, ELEMENT_IDS, openSessions, type AppSession } from './state';
import { setProjectWindowInfo } from './window-mode';

const SESSION: AppSession = { sessionId: 's1', projectPath: '/work/app' };
const api = {
  getActiveSessions: vi.fn<() => Promise<string[]>>(),
  stopSession: vi.fn<(id: string) => Promise<{ ok: boolean; error?: string }>>(),
  runInMainWindow: vi.fn<(name: string, args: unknown[]) => Promise<boolean>>(),
};
/** The sessions main says are running. */
const running = new Set<string>();
let areTerminalsShown = true;

/** The session's terminal in the page, with `className`. */
function openTerminal(id: string, className = 'visible', over: Record<string, unknown> = {}): HTMLElement {
  const element = document.createElement('div');
  element.className = className;
  byId(ELEMENT_IDS.terminalsEl).append(element);
  openSessions.set(id, terminalEntry({ session: { ...SESSION, sessionId: id }, element, ...over }));
  return element;
}

const resumedAs = (isShown: boolean): unknown[][] => [[expect.objectContaining({ sessionId: 's1' }), null, { showFailure: false, isShown }]];
const flush = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  for (const fn of [...Object.values(doubles), ...Object.values(api)]) fn.mockReset();
  running.clear();
  running.add('s1');
  areTerminalsShown = true;
  api.getActiveSessions.mockImplementation(() => Promise.resolve([...running]));
  api.stopSession.mockImplementation((id) => {
    running.delete(id);
    return Promise.resolve({ ok: true });
  });
  doubles.unarchiveSessionBeforeOpen.mockResolvedValue(true);
  doubles.openSession.mockResolvedValue(undefined);
  doubles.sessionToOpen.mockResolvedValue(null);
  setApi(api);
  document.body.replaceChildren(...Object.values(ELEMENT_IDS).map((id) => Object.assign(document.createElement('div'), { id })));
  byId(ELEMENT_IDS.terminalArea).append(byId(ELEMENT_IDS.terminalsEl));
  byId(ELEMENT_IDS.terminalArea).getClientRects = () => partly<DOMRectList>({ length: areTerminalsShown ? 1 : 0 });
  app.activeSessionId = null;
  app.activePtyIds = new Set(['s1']);
});

afterEach(() => {
  openSessions.clear();
  setProjectWindowInfo(null);
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a running session', () => {
  test('stops, and once main has seen its end it is resumed with its history; until then its end is not one', async () => {
    openTerminal('s1');
    app.activeSessionId = 's1';
    api.stopSession.mockResolvedValue({ ok: true });
    const restart = restartSession('s1');
    await vi.advanceTimersByTimeAsync(1000);
    expect(isRestarting('s1')).toBe(true);
    expect(doubles.openSession).not.toHaveBeenCalled();
    running.delete('s1');
    await vi.advanceTimersByTimeAsync(200);
    expect(await restart).toEqual({ ok: true });
    expect(isRestarting('s1')).toBe(false);
    expect(app.activePtyIds.has('s1')).toBe(false);
    expect(callsOf(doubles.destroySession)).toEqual([['s1', { forgetPersisted: false, preserveHistory: true }]]);
    expect(callsOf(doubles.openSession)).toEqual(resumedAs(false));
  });

  test('a second press while it is on its way gets the end of the first; after it, the session restarts again', async () => {
    openTerminal('s1');
    const both = Promise.all([restartSession('s1'), restartSession('s1', { isShown: true })]);
    await flush();
    expect(await both).toEqual([{ ok: true }, { ok: true }]);
    expect(api.stopSession).toHaveBeenCalledTimes(1);
    running.add('s1');
    void restartSession('s1');
    await flush();
    expect(api.stopSession).toHaveBeenCalledTimes(2);
  });

  test('one with no terminal here is found by its id', async () => {
    doubles.sessionToOpen.mockResolvedValue(SESSION);
    const restart = restartSession('s1', { isShown: true });
    await flush();
    expect(await restart).toEqual({ ok: true });
    expect(callsOf(doubles.sessionToOpen)).toEqual([['s1']]);
    expect(callsOf(doubles.openSession)).toEqual(resumedAs(true));
    expect(doubles.showSession).not.toHaveBeenCalled();
  });
});

// The session's terminal goes and another comes: the user sees it where it was, and nothing else moves.
describe('what is on screen', () => {
  test.each<[string, () => void, boolean]>([
    [
      'the only one, or one of a split or of the grid: its new terminal takes its place',
      () => {
        openTerminal('s1');
      },
      true,
    ],
    [
      'another tab is in front: nothing comes on screen',
      () => {
        openTerminal('s1', '');
      },
      false,
    ],
    [
      'the Cards: they start a terminal by themselves, and showing one would close them',
      () => {
        openTerminal('s1');
        byId(ELEMENT_IDS.terminalArea).classList.add('sessions-cards');
      },
      false,
    ],
    [
      'the terminals are behind another view',
      () => {
        openTerminal('s1');
        areTerminalsShown = false;
      },
      false,
    ],
    [
      'a terminal that is elsewhere, as in a panel',
      () => {
        document.body.append(openTerminal('s1'));
      },
      false,
    ],
  ])('%s', async (_where, open, isShownAgain) => {
    open();
    app.activeSessionId = 's1';
    const restart = restartSession('s1');
    await flush();
    await restart;
    expect(callsOf(doubles.showSession)).toEqual(isShownAgain ? [['s1']] : []);
  });

  test.each<[string, () => void]>([
    [
      'another session was chosen',
      () => {
        app.activeSessionId = 's2';
      },
    ],
    [
      'another view was opened',
      () => {
        areTerminalsShown = false;
      },
    ],
  ])('%s while it was starting: the user stays there', async (_what, meanwhile) => {
    openTerminal('s1');
    app.activeSessionId = 's1';
    doubles.openSession.mockImplementation(() => {
      meanwhile();
      return Promise.resolve();
    });
    const restart = restartSession('s1');
    await flush();
    expect(await restart).toEqual({ ok: true });
    expect(doubles.showSession).not.toHaveBeenCalled();
  });

  test('one in a window of its own goes back there, and does not come in front here', async () => {
    openTerminal('s1', '', { shadow: true });
    const restart = restartSession('s1', { isShown: true });
    await flush();
    expect(await restart).toEqual({ ok: true });
    expect(callsOf(doubles.openSession)).toEqual(resumedAs(false));
    expect(callsOf(doubles.popOutSession)).toEqual([['s1']]);
  });
});

describe('what does not go through', () => {
  test('one that is not running any more, or not here any more: nothing is done, and the answer says it is over', async () => {
    openTerminal('s1');
    running.clear();
    expect(await restartSession('s1')).toEqual({ ok: false, isOver: true, error: 'This session is not running any more.' });
    expect(await restartSession('gone')).toEqual({ ok: false, isOver: true, error: 'This session is no longer here.' });
    expect(api.stopSession).not.toHaveBeenCalled();
    expect(doubles.destroySession).not.toHaveBeenCalled();
  });

  test('an archived one the user does not take out of the archive is left running, with no error', async () => {
    openTerminal('s1');
    doubles.unarchiveSessionBeforeOpen.mockResolvedValue(false);
    expect(await restartSession('s1')).toEqual({ ok: true });
    expect(api.stopSession).not.toHaveBeenCalled();
  });

  test('one main cannot stop stays as it is, with what main says, in its window too', async () => {
    openTerminal('s1', '', { shadow: true });
    api.stopSession.mockResolvedValue({ ok: false, error: 'No such process' });
    expect(await restartSession('s1')).toEqual({ ok: false, error: 'No such process' });
    expect(doubles.destroySession).not.toHaveBeenCalled();
    expect(doubles.popOutSession).not.toHaveBeenCalled();
    expect(isRestarting('s1')).toBe(false);
  });

  test('one that does not end in ten seconds is not resumed', async () => {
    openTerminal('s1');
    api.stopSession.mockResolvedValue({ ok: true });
    const restart = restartSession('s1');
    await vi.advanceTimersByTimeAsync(50 * 200);
    expect(await restart).toEqual({ ok: false, error: 'The session did not stop, so it was not resumed.' });
    expect(doubles.openSession).not.toHaveBeenCalled();
  });

  test.each([
    [{ ok: false, error: 'claude is not installed' }, 'claude is not installed'],
    [{ ok: false }, 'no reason was given'],
  ])('one that stopped and did not start again says how to go on: %o', async (failed, why) => {
    openTerminal('s1');
    doubles.openSession.mockResolvedValue(failed);
    const restart = restartSession('s1');
    await flush();
    expect(await restart).toEqual({ ok: false, error: `The session stopped, and did not start again: ${why}\n\nOpen it to try again.` });
    // Its terminal says why: it is shown where the other was.
    expect(callsOf(doubles.showSession)).toEqual([['s1']]);
  });

  test.each<[string, () => void]>([
    [
      'asking main',
      () => {
        api.getActiveSessions.mockRejectedValue(new Error('main is gone'));
      },
    ],
    [
      'the archive',
      () => {
        doubles.unarchiveSessionBeforeOpen.mockRejectedValue(new Error('main is gone'));
      },
    ],
  ])('a failure of %s is an answer too, never a rejection', async (_what, fail) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    openTerminal('s1');
    fail();
    expect(await restartSession('s1')).toEqual({ ok: false, error: 'Could not restart the session: main is gone' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(isRestarting('s1')).toBe(false);
  });
});

describe("a project's tab in a window of its own", () => {
  test('sends it to the main window, which has the terminals', async () => {
    setProjectWindowInfo({ projectId: 'p1', tab: 'env' });
    api.runInMainWindow.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await restartSession('s1', { isShown: true })).toEqual({ ok: true });
    expect(await restartSession('s1')).toEqual({ ok: false, error: 'The main window is not open.' });
    expect(callsOf(api.runInMainWindow)).toEqual([
      ['restartSession', ['s1', { isShown: true }]],
      ['restartSession', ['s1', { isShown: false }]],
    ]);
    expect(api.stopSession).not.toHaveBeenCalled();
  });

  test('a failure is told here when the session was to come in front here, else in that window; an end says nothing', async () => {
    openTerminal('s1');
    const done = restartForWindow('s1', undefined, 7);
    await flush();
    await done;
    expect(doubles.alertOnTarget).not.toHaveBeenCalled();
    expect(doubles.tellStartFailed).not.toHaveBeenCalled();

    running.clear();
    await restartForWindow('s1', { isShown: true }, 7);
    expect(callsOf(doubles.alertOnTarget)).toEqual([['This session is not running any more.']]);
    await restartForWindow('s1', {}, 7);
    expect(must(callsOf(doubles.tellStartFailed)[0])).toEqual([7, null, 'This session is not running any more.']);
  });
});
