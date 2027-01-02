// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Hand over tonight and "While you are away": what can be chosen, what is sent to main and when, the queue that can be
// changed or taken back, the clock of a night, and what the header button and the morning notification open.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AgentProfile, AgentProfileRow } from '../../../../shared/src/agent-profile';
import type { NightItemView, UnattendedSettings, WaitView } from '../../../common/ipc/agents-unattended-api';
import { alertOnTarget } from '../../ui/overlay-target';
import { callArg, instance, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

vi.mock('../../ui/overlay-target', async (actual) => ({ ...(await actual()), alertOnTarget: vi.fn() }));
const inApp = vi.hoisted(() => vi.fn());
vi.mock('../../app/shell/open-in-app', () => ({ openInApp: inApp }));

import { app } from '../../app/shell/state';
import { agentActions } from '../agent-profiles/agent-actions';
import { installUnattended, openedSummary } from './install';
import { nightWindow, whenText } from '../../../../shared/src/agents-away-unattended';
import { openHandOver, openUnattended } from './open';

const settings: UnattendedSettings = { reserveDay: 0, reserveNight: 0, nightFrom: '23:00', nightTo: '07:00', unread: 'start', morningAt: '' };
const agent = (id: string, extra: Partial<AgentProfileRow> = {}): AgentProfileRow => partly<AgentProfileRow>({ id, name: `Agent ${id}`, cli: 'claude', permissions: {}, status: 'active', approved: true, ...extra });
const choices = {
  entries: [
    { kind: 'todo' as const, id: 't1', text: 'Call Fernwood', phase: null, taken: '' },
    { kind: 'item' as const, id: 'i1', text: 'Build the form', phase: 'Phase one', taken: '' },
    { kind: 'item' as const, id: 'i2', text: 'Taken one', phase: 'Phase one', taken: 'With the factory' },
  ],
  repositories: [],
};
let changed: () => void = () => {};
const api = {
  getAgentProfiles: vi.fn(),
  getUnattendedSettings: vi.fn(),
  getHandOverChoices: vi.fn(),
  getEffectiveSettings: vi.fn(),
  handOverTonight: vi.fn(),
  getUnattendedState: vi.fn(),
  getMorningSummary: vi.fn(),
  changeNightItem: vi.fn(),
  cancelNightItem: vi.fn(),
  cancelSessionWait: vi.fn(),
  onUnattendedChanged: (callback: () => void) => {
    changed = callback;
    return () => {};
  },
};
const setProjects = (...names: string[]): void => {
  app.cachedProjectTree = partly<typeof app.cachedProjectTree>({ projects: names.map((name, index) => partly<(typeof app.cachedProjectTree.projects)[number]>({ id: `p${index + 1}`, name, root: `/work/p${index + 1}`, status: 'active', folders: [] })) });
};
const settle = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
const dialog = (): HTMLElement | null => document.querySelector('.agp-un-dialog');
const find = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const button = (text: string): HTMLButtonElement =>
  instance(
    all('button').find((one) => one.textContent === text),
    HTMLButtonElement,
  );
const selectIn = (label: string): HTMLSelectElement =>
  must(
    all('.agp-un-field')
      .find((one) => one.textContent.startsWith(label))
      ?.querySelector('select'),
  );
const inputIn = (label: string): HTMLInputElement =>
  must(
    all('.agp-un-field')
      .find((one) => one.textContent.startsWith(label))
      ?.querySelector('input'),
  );
const press = async (text: string): Promise<void> => {
  await act(() => {
    button(text).click();
    return Promise.resolve();
  });
  await settle();
};
async function run(what: () => unknown): Promise<void> {
  await act(async () => {
    await what();
  });
  await settle();
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 0, 5, 18, 0));
  vi.clearAllMocks();
  setProjects('Fernwood Shop', 'Tidewater API');
  api.getAgentProfiles.mockResolvedValue([agent('a1'), agent('a2'), agent('a3', { approved: false }), agent('a4', { status: 'archived' })]);
  api.getUnattendedSettings.mockResolvedValue(settings);
  api.getHandOverChoices.mockResolvedValue(choices);
  api.getEffectiveSettings.mockResolvedValue({ permissionMode: 'auto' });
  api.handOverTonight.mockResolvedValue({ ok: true, queued: 1 });
  api.getUnattendedState.mockResolvedValue({ waits: [], night: [] });
  api.getMorningSummary.mockResolvedValue([]);
  api.changeNightItem.mockResolvedValue({ ok: true });
  api.cancelNightItem.mockResolvedValue({ ok: true });
  api.cancelSessionWait.mockResolvedValue({ ok: true });
  window.api = partly<typeof window.api>(api);
});

afterEach(async () => {
  for (const close of all('.agp-un-dialog .add-project-cancel-btn, .agp-un-dialog .add-project-add-btn').slice(-1)) await run(() => close.click());
  await run(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  cleanup();
  document.body.innerHTML = '';
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

describe('the night from two clock times', () => {
  const at = (day: number, hour: number, minute = 0): number => new Date(2026, 0, day, hour, minute).getTime();

  test('is tonight, ending the next day, when it has not begun', () => {
    expect(nightWindow('23:00', '07:00', new Date(at(5, 18)))).toEqual({ startAt: at(5, 23), until: at(6, 7) });
  });

  test('is the one running now after midnight', () => {
    expect(nightWindow('23:00', '07:00', new Date(at(6, 2)))).toEqual({ startAt: at(5, 23), until: at(6, 7) });
  });

  test('is the next one at the very end of one', () => {
    expect(nightWindow('23:00', '07:00', new Date(at(6, 7)))).toEqual({ startAt: at(6, 23), until: at(7, 7) });
  });

  test('a window inside one day that is over is tomorrow, and equal times make a whole day', () => {
    expect(nightWindow('09:00', '10:00', new Date(at(5, 18)))).toEqual({ startAt: at(6, 9), until: at(6, 10) });
    expect(nightWindow('09:00', '09:00', new Date(at(5, 8)))).toEqual({ startAt: at(4, 9), until: at(5, 9) });
  });

  test('a moment is said by its day and time', () => {
    expect(whenText(at(5, 23, 30))).toBe('Mon 23:30');
  });
});

describe('Hand over tonight', () => {
  test('nothing opens without an agent that can start or without a project, and says which is missing', async () => {
    api.getAgentProfiles.mockResolvedValue([agent('a3', { approved: false })]);
    await run(() => openHandOver());
    expect(alertOnTarget).toHaveBeenLastCalledWith('No agent can start a session yet. Create or approve one in the Agents tab.');
    api.getAgentProfiles.mockResolvedValue([agent('a1')]);
    setProjects();
    await run(() => openHandOver());
    expect(alertOnTarget).toHaveBeenLastCalledWith('Add a project first: the work is handed over in a project.');
    expect(dialog()).toBeNull();
  });

  test('opens on the asked project, agent and item, and sends only what is chosen with the night of its times', async () => {
    await run(() => openHandOver({ projectId: 'p2', profileId: 'a2', itemText: 'Build the form' }));
    expect(selectIn('Project').value).toBe('p2');
    expect(selectIn('Agent').value).toBe('a2');
    expect([...selectIn('Agent').options].map((one) => one.value)).toEqual(['a1', 'a2']);
    expect(api.getHandOverChoices).toHaveBeenCalledWith('p2');
    const rows = all('.agp-un-row').map((row) => [row.textContent, row.querySelector('input')?.checked, row.querySelector('input')?.disabled]);
    expect(rows).toEqual([
      ['Call FernwoodTodo', false, false],
      ['Build the formPhase one', true, false],
      ['Taken onePhase one · With the factory', false, true],
    ]);
    const boxes = all('.agp-un-row input');
    await run(() => boxes[0]?.click());
    await run(() => fireEvent.change(inputIn('Start at'), { target: { value: '22:00' } }));
    await run(() => fireEvent.change(inputIn('Not after'), { target: { value: '06:00' } }));
    await run(() => fireEvent.change(inputIn('At once'), { target: { value: '3' } }));
    await press('Hand over');
    expect(api.handOverTonight).toHaveBeenCalledWith({ projectId: 'p2', profileId: 'a2', parallel: 3, entryIds: ['i1', 't1'], startAt: new Date(2026, 0, 5, 22).getTime(), until: new Date(2026, 0, 6, 6).getTime() });
    expect(dialog()).toBeNull();
  });

  test('with nothing chosen it says so and sends nothing', async () => {
    await run(() => openHandOver());
    expect(selectIn('Project').value).toBe('p1');
    expect(selectIn('Agent').value).toBe('a1');
    await run(() => all('.agp-un-row input')[0]?.click());
    await run(() => all('.agp-un-row input')[0]?.click());
    await press('Hand over');
    expect(dialog()?.textContent).toContain('Choose at least one todo or item.');
    expect(api.handOverTonight).not.toHaveBeenCalled();
  });

  test('a refusal of main stays on the dialog', async () => {
    api.handOverTonight.mockResolvedValue({ error: 'The quota is full.' });
    await run(() => openHandOver({ itemText: 'Call Fernwood' }));
    await press('Hand over');
    expect(dialog()?.textContent).toContain('The quota is full.');
  });

  test('with several repositories one is chosen and sent; another project forgets the choice and the items', async () => {
    api.getHandOverChoices.mockResolvedValue({
      ...choices,
      repositories: [
        { path: '/work/shop', name: 'shop' },
        { path: '/work/api', name: 'api' },
      ],
    });
    await run(() => openHandOver({ itemText: 'Call Fernwood' }));
    await run(() => fireEvent.change(selectIn('Repository'), { target: { value: '/work/api' } }));
    await press('Hand over');
    expect(callArg(api.handOverTonight, 0, 0)).toMatchObject({ repository: '/work/api', entryIds: ['t1'] });
    await run(() => openHandOver({ itemText: 'Call Fernwood' }));
    await run(() => fireEvent.change(selectIn('Repository'), { target: { value: '/work/api' } }));
    await run(() => fireEvent.change(selectIn('Project'), { target: { value: 'p2' } }));
    expect(selectIn('Repository').value).toBe('/work/shop');
    expect(api.getHandOverChoices).toHaveBeenLastCalledWith('p2');
    await run(() => fireEvent.change(selectIn('Agent'), { target: { value: 'a2' } }));
    expect(selectIn('Agent').value).toBe('a2');
  });

  const asks = (): string => document.querySelector('.asking-mode')?.textContent ?? '';

  test("says when nothing would stop the sessions, by the project's mode or the agent's", async () => {
    const line = (): string => document.querySelector('.bypass-mode')?.textContent ?? '';
    api.getEffectiveSettings.mockResolvedValue({ permissionMode: 'bypassPermissions' });
    api.getAgentProfiles.mockResolvedValue([agent('a1'), agent('a2', { permissions: { permissionMode: 'auto' } })]);
    await run(() => openHandOver({ projectId: 'p1' }));
    expect(line()).toBe('Claude starts in Bypass: it runs everything without asking.');
    await run(() => fireEvent.change(selectIn('Agent'), { target: { value: 'a2' } }));
    expect(line()).toBe('');
  });

  test("says when the sessions would wait for a yes, by the project's mode or the agent's", async () => {
    api.getEffectiveSettings.mockImplementation((root: string) => Promise.resolve({ permissionMode: root === '/work/p1' ? 'auto' : 'default' }));
    api.getAgentProfiles.mockResolvedValue([agent('a1'), agent('a2', { permissions: { permissionMode: 'plan' } })]);
    await run(() => openHandOver({ projectId: 'p1' }));
    expect(asks()).toBe('');
    await run(() => fireEvent.change(selectIn('Agent'), { target: { value: 'a2' } }));
    expect(asks()).toBe("Claude asks for permission here (Plan Mode). With nobody at the computer, the session waits for you. Choose another mode in the agent's permissions.");
    await run(() => fireEvent.change(selectIn('Agent'), { target: { value: 'a1' } }));
    await run(() => fireEvent.change(selectIn('Project'), { target: { value: 'p2' } }));
    expect(asks()).toContain("(Manual). With nobody at the computer, the session waits for you. Choose another mode in the agent's permissions.");
  });

  test('a mode that cannot be read says nothing, and a late answer for the project that was left neither', async () => {
    let late: (settings: object) => void = () => {};
    api.getEffectiveSettings.mockImplementationOnce(() => new Promise((resolve) => (late = resolve))).mockRejectedValue(new Error('gone'));
    await run(() => openHandOver({ projectId: 'p1' }));
    await run(() => fireEvent.change(selectIn('Project'), { target: { value: 'p2' } }));
    await run(() => late({ permissionMode: 'default' }));
    expect(asks()).toBe('');
  });

  test('a project with nothing open says so, and one that cannot be read says why', async () => {
    api.getHandOverChoices.mockResolvedValue({ entries: [], repositories: [] });
    await run(() => openHandOver());
    expect(dialog()?.textContent).toContain('No open todo or plan item.');
    api.getHandOverChoices.mockResolvedValue({ error: 'This project has no repository.' });
    await run(() => fireEvent.change(selectIn('Project'), { target: { value: 'p2' } }));
    expect(dialog()?.textContent).toContain('This project has no repository.');
  });

  test('a late answer for the project that was left does not replace the list of the new one', async () => {
    let answer: (value: object) => void = () => {};
    api.getHandOverChoices.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await run(() => openHandOver());
    await run(() => fireEvent.change(selectIn('Project'), { target: { value: 'p2' } }));
    await run(() => answer({ entries: [{ kind: 'todo', id: 'x', text: 'Of the old project', phase: null, taken: '' }], repositories: [] }));
    expect(dialog()?.textContent).not.toContain('Of the old project');
    expect(dialog()?.textContent).toContain('Call Fernwood');
  });
});

describe('While you are away', () => {
  const item = (id: string, extra: Partial<NightItemView>): NightItemView => ({
    id,
    projectId: 'p1',
    project: 'Fernwood Shop',
    text: `Item ${id}`,
    profileId: 'a1',
    agent: 'Rev',
    startAt: new Date(2026, 0, 5, 23).getTime(),
    until: new Date(2026, 0, 6, 7).getTime(),
    parallel: 1,
    status: 'queued',
    sessionId: null,
    branch: null,
    detail: '',
    ...extra,
  });
  const wait: WaitView = { id: 'w1', sessionId: 's9', session: 'Fix parser', text: 'for the checks of a branch', kind: 'ci', createdAt: 0, expiresAt: 0 };
  const rowOf = (text: string): HTMLElement => must(all('.agp-un-row').find((row) => row.querySelector('.agp-un-text')?.firstChild?.textContent === text));

  test('every section says it is empty', async () => {
    api.getUnattendedState.mockRejectedValue(new Error('closed'));
    api.getMorningSummary.mockRejectedValue(new Error('closed'));
    await run(openUnattended);
    for (const text of ['No branch waits for a review.', 'Nothing is handed over.', 'No session waits.', 'Nothing to tell.']) expect(dialog()?.textContent).toContain(text);
    await press('Close');
    expect(dialog()).toBeNull();
  });

  test('a branch to review, the queue, the running and failed ones; cancelled ones are not there', async () => {
    api.getUnattendedState.mockResolvedValue({ waits: [], night: [item('r', { status: 'review', branch: 'night/r', sessionId: 's1' }), item('q', {}), item('run', { status: 'running', branch: 'night/run' }), item('f', { status: 'failed', detail: 'no commit' }), item('c', { status: 'cancelled' })] });
    await run(openUnattended);
    expect(rowOf('Item r').textContent).toContain('Rev · Fernwood Shop · branch night/r');
    expect(rowOf('Item q').textContent).toContain('starts Mon 23:00, not after Tue 07:00');
    expect(rowOf('Item run').textContent).toContain('night/run');
    expect(rowOf('Item f').textContent).toContain('Rev · Fernwood Shop · failed · no commit');
    expect(dialog()?.textContent).not.toContain('Item c');
    await run(() => button('Open session').click());
    expect(inApp).toHaveBeenCalledWith({ kind: 'session', sessionId: 's1' });
    expect(dialog()).toBeNull();
  });

  test('a queued item gets a new start only when the time changes, and can be cancelled', async () => {
    api.getUnattendedState.mockResolvedValue({ waits: [], night: [item('q', {})] });
    await run(openUnattended);
    const time = instance(find('input[type="time"]'), HTMLInputElement);
    expect(time.value).toBe('23:00');
    await run(() => fireEvent.blur(time));
    await run(() => fireEvent.blur(time, { target: { value: '' } }));
    expect(api.changeNightItem).not.toHaveBeenCalled();
    await run(() => fireEvent.blur(time, { target: { value: '21:00' } }));
    expect(api.changeNightItem).toHaveBeenCalledWith('q', { startAt: new Date(2026, 0, 5, 21).getTime(), until: new Date(2026, 0, 6, 7).getTime() });
    await press('Cancel');
    expect(api.cancelNightItem).toHaveBeenCalledWith('q');
  });

  test('a waiting session can be opened or let go, and the list is read again when main says so', async () => {
    api.getUnattendedState.mockResolvedValue({ waits: [wait], night: [] });
    await run(openUnattended);
    expect(rowOf('Fix parser').textContent).toContain('Waits for the checks of a branch');
    await press('Stop waiting');
    expect(api.cancelSessionWait).toHaveBeenCalledWith('w1');
    api.getUnattendedState.mockResolvedValue({ waits: [], night: [] });
    await run(() => changed());
    expect(dialog()?.textContent).toContain('No session waits.');
    api.getUnattendedState.mockResolvedValue({ waits: [wait], night: [] });
    await run(() => changed());
    await press('Open session');
    expect(inApp).toHaveBeenCalledWith({ kind: 'session', sessionId: 's9' });
  });

  test('the last summary lists what was done, stopped and left to review, opening the ones that have a session', async () => {
    api.getMorningSummary.mockResolvedValue([
      { kind: 'done', text: 'Form built', sessionId: 's2' },
      { kind: 'stopped', text: 'Quota full', sessionId: null },
      { kind: 'review', text: 'Branch night/x', sessionId: null },
    ]);
    await run(openUnattended);
    expect(rowOf('Form built').textContent).toContain('Done');
    expect(rowOf('Quota full').textContent).toContain('Stopped');
    expect(rowOf('Branch night/x').textContent).toContain('To review');
    expect(rowOf('Quota full').querySelector('button')).toBeNull();
    await press('Open session');
    expect(inApp).toHaveBeenCalledWith({ kind: 'session', sessionId: 's2' });
  });
});

describe('where it is opened from', () => {
  test('the click of the morning notification opens the list, any other page does not', async () => {
    await run(() => expect(openedSummary('plans/brief')).toBe(false));
    expect(dialog()).toBeNull();
    await run(() => expect(openedSummary('unattended/brief')).toBe(true));
    expect(dialog()).not.toBeNull();
  });

  test('the header button of an agent hands over to it, or says why it cannot', async () => {
    installUnattended();
    const action = must(agentActions.get().find((one) => one.id === 'hand-over'));
    await run(() => action.run(partly<AgentProfile>(agent('a2', { approved: false })), document.body));
    expect(alertOnTarget).toHaveBeenCalledWith('Approve this agent before its first session.');
    expect(dialog()).toBeNull();
    await run(() => action.run(partly<AgentProfile>(agent('a2')), document.body));
    expect(selectIn('Agent').value).toBe('a2');
  });
});
