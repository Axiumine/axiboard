// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions of sessions in a window: which are shown, with all they say for
// the session in front, the two answers, and that they go when the main process
// says so. The main process is a fake one.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Confirmation } from '../../../common/ipc/confirmations-api';
import { ObservableValue } from '../../state/observable';
import { must } from '../../../../testing/must';

const fns = vi.hoisted((): { openInApp: ReturnType<typeof vi.fn>; open: Map<string, unknown>; mode: { project: boolean; session: boolean }; front: unknown } => (
  { openInApp: vi.fn(), open: new Map(), mode: { project: false, session: false }, front: null }));
vi.mock('../../app/shell/open-in-app', () => ({ openInApp: fns.openInApp }));
vi.mock('../../app/shell/window-mode', () => ({ projectWindow: () => fns.mode.project, sessionWindow: () => fns.mode.session }));
vi.mock('../../app/shell/state', () => ({ openSessions: fns.open, appValue: () => fns.front }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const question = (id: string, sessionId: string, more: Partial<Confirmation> = {}): Confirmation => ({
  id, sessionId, from: `Session ${sessionId}`, tool: 'run_task', title: `Start the task "${id}"`,
  details: [{ label: 'Command', value: 'npm run build\n&& npm run deploy' }, { label: 'Folder', value: '/work/app' }],
  askedAt: 0, expiresAt: Date.UTC(2026, 0, 5, 10), ...more,
});

let first: Confirmation[] = [];
let listener: ((open: Confirmation[]) => void) | null = null;
const api = {
  getConfirmations: vi.fn(() => Promise.resolve(first)),
  answerConfirmation: vi.fn(() => Promise.resolve({ ok: true })),
  onConfirmationsChanged: (callback: (open: Confirmation[]) => void) => { listener = callback; return () => { listener = null; }; },
};

const settle = (does: () => unknown = () => {}) => act(async () => {
  does();
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
});
const texts = (selector: string): (string | null)[] => [...document.querySelectorAll(selector)].map(node => node.textContent);
const button = (name: string): HTMLButtonElement => must([...document.querySelectorAll('button')].find(one => one.textContent === name));
const tell = (open: Confirmation[]) => settle(() => { must(listener)(open); });
const install = async () => {
  const page = await import('./install');
  await settle(() => { page.installConfirmations(); });
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  fns.open.clear();
  Object.assign(fns.mode, { project: false, session: false });
  fns.front = new ObservableValue<string | null>('s1');
  first = [question('one', 's1'), question('two', 's2')];
  listener = null;
  Object.assign(window, { api });
});
afterEach(() => { document.body.innerHTML = ''; });

test('the question of the session in front says all of it; another one says who asks and leads there', async () => {
  await install();
  expect(texts('.confirm-from')).toEqual(['Session s1 asks', 'Session s2 asks']);
  expect(texts('.confirm-title')).toEqual(['Start the task "one"', 'Start the task "two"']);
  expect(texts('.confirm-details dt')).toEqual(['Command', 'Folder']);
  expect(texts('.confirm-details dd')).toEqual(['npm run build\n&& npm run deploy', '/work/app']);
  expect(texts('.confirm-note')).toEqual([`No answer by ${new Date(first[0]?.expiresAt ?? 0).toLocaleTimeString()} counts as a no.`]);
  expect(texts('.confirm-actions button')).toEqual(["Don't allow", 'Allow', 'Show']);
  expect(document.activeElement).toBe(document.body);
  await settle(() => { button('Show').click(); });
  expect(fns.openInApp).toHaveBeenCalledWith({ kind: 'session', sessionId: 's2' });
  expect(texts('.confirm-actions button')).toEqual(["Don't allow", 'Allow', "Don't allow", 'Allow']);
  expect(api.answerConfirmation).not.toHaveBeenCalled();
});

test('the session in front changes, and its question opens', async () => {
  await install();
  await settle(() => { (fns.front as ObservableValue<string | null>).set('s2'); });
  expect(texts('.confirm-card .confirm-actions button')).toEqual(['Show', "Don't allow", 'Allow']);
});

test('Allow is a yes and Don\'t allow a no; the second press of a double click answers nothing', async () => {
  await install();
  await settle(() => { button('Allow').click(); });
  expect(api.answerConfirmation).toHaveBeenLastCalledWith('one', true);
  await settle(() => { button("Don't allow").click(); });
  expect(api.answerConfirmation).toHaveBeenLastCalledWith('one', false);
  await settle(() => { button('Allow').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })); });
  expect(api.answerConfirmation).toHaveBeenCalledTimes(2);
});

test('a question answered elsewhere or out of time goes, and a late first read does not bring it back', async () => {
  let read: (open: Confirmation[]) => void = () => {};
  api.getConfirmations.mockImplementationOnce(() => new Promise<Confirmation[]>((resolve) => { read = resolve; }));
  await install();
  await tell([question('three', 's1')]);
  await settle(() => { read(first); });
  expect(texts('.confirm-title')).toEqual(['Start the task "three"']);
  await tell([]);
  expect(document.querySelector('.confirm-stack')).toBeNull();
});

test('a window of one session or project shows the questions of its own sessions only', async () => {
  for (const mode of ['session', 'project'] as const) {
    vi.resetModules();
    document.body.innerHTML = '';
    Object.assign(fns.mode, { project: false, session: false, [mode]: true });
    fns.open.set('s2', {});
    await install();
    expect(texts('.confirm-from')).toEqual(['Session s2 asks']);
  }
});

test('a window without the questions in its api shows nothing', async () => {
  Object.assign(window, { api: undefined });
  await install();
  expect(document.querySelector('.confirm-stack')).toBeNull();
});
