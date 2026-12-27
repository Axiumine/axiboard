// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The open questions of the notification center: the rows, Answer and Dismiss, the reading every few seconds while in
// sight, and Settings › Features turning it off.
// Run: npx vitest run src/renderer/views/notifications/OpenQuestions.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { OpenQuestion } from '../../../common/ipc/notifications-api';
import { OpenQuestions } from './OpenQuestions';

const NOW = Date.UTC(2026, 11, 16, 12);
const question = (id: string, extra: Partial<OpenQuestion> = {}): OpenQuestion => ({ sessionId: id, callId: `call-${id}`, session: `Session ${id}`, project: 'Shop', text: `Question of ${id}?`, more: 0, at: NOW - 60_000, ...extra });

let items: OpenQuestion[] = [];
let settings: { showOpenQuestions?: boolean } | null = null;
let settingsFail = false;
type Change = { settings: unknown; changed: string[] };
let listeners: ((change: Change) => void)[] = [];
const onOpened = vi.fn();
const api = {
  getSetting: vi.fn(() => (settingsFail ? Promise.reject(new Error('no')) : Promise.resolve(settings))),
  onGlobalSettingsChanged: (listener: (change: Change) => void) => {
    listeners.push(listener);
  },
  getOpenQuestions: vi.fn(() => Promise.resolve(items)),
  dismissOpenQuestion: vi.fn((callId: string) => {
    items = items.filter((one) => one.callId !== callId);
    return Promise.resolve();
  }),
  openQuestionSession: vi.fn((sessionId: string) => Promise.resolve({ opened: sessionId !== 'gone' })),
};

const wait = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const click = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await wait();
};
/** The settings saved anew, as Settings tells every window. */
const change = async (saved: unknown) => {
  act(() => {
    for (const listener of listeners) listener({ settings: saved, changed: ['showOpenQuestions'] });
  });
  await wait();
};
const section = () => document.querySelector<HTMLElement>('.notif-questions');

async function show(into?: HTMLElement) {
  const view = <OpenQuestions onOpened={onOpened} />;
  const rendered = render(into ? createPortal(view, into) : view);
  await wait();
  return rendered;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  Object.assign(window, { api });
  items = [];
  settings = null;
  settingsFail = false;
  listeners = [];
  onOpened.mockClear();
  for (const call of [api.getOpenQuestions, api.dismissOpenQuestion, api.openQuestionSession]) call.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

test('with no question there is nothing to see', async () => {
  await show();
  expect(section()).not.toBeVisible();
  expect(api.getOpenQuestions).toHaveBeenCalledTimes(1);
});

test('each question shows its session, project, words and how many more', async () => {
  items = [question('a', { more: 2 }), question('b', { project: null })];
  await show();
  expect(screen.getByRole('heading', { name: 'Open questions' })).toBeVisible();
  const [first, second] = screen.getAllByRole('listitem');
  expect(first).toHaveTextContent(/Session a.*Shop.*Question of a\?.*\+ 2 more/);
  expect(second).not.toHaveTextContent('Shop');
  expect(second).not.toHaveTextContent('more');
});

test('an answer with no list leaves nothing to see', async () => {
  items = [question('a')];
  api.getOpenQuestions.mockImplementationOnce(() => Promise.resolve(JSON.parse('null')));
  await show();
  expect(section()).not.toBeVisible();
});

test('Answer opens the session and closes the center', async () => {
  items = [question('a')];
  await show();
  await click('Answer: Session a');
  expect(api.openQuestionSession).toHaveBeenCalledWith('a');
  expect(onOpened).toHaveBeenCalledTimes(1);
});

test('a session that is gone says so and the list is read again', async () => {
  items = [question('gone')];
  await show();
  items = [];
  await click('Answer: Session gone');
  expect(screen.getByRole('alert')).toHaveTextContent('Its session is not in Axiboard any more.');
  expect(screen.queryByRole('listitem')).toBeNull();
  expect(onOpened).not.toHaveBeenCalled();
});

test('what went wrong goes after a moment, and at the next Dismiss', async () => {
  items = [question('gone'), question('a')];
  await show();
  await click('Answer: Session gone');
  expect(screen.getByRole('alert')).toBeVisible();
  await click('Dismiss: Session a');
  expect(screen.queryByRole('alert')).toBeNull();
  await click('Answer: Session gone');
  items = [];
  await wait(5000);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(section()).not.toBeVisible();
});

test('Dismiss takes the question out', async () => {
  items = [question('a'), question('b')];
  await show();
  await click('Dismiss: Session a');
  expect(api.dismissOpenQuestion).toHaveBeenCalledWith('call-a');
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
});

test('it is read again every 5 seconds, not while a read runs, and no more once closed', async () => {
  const { unmount } = await show();
  items = [question('a')];
  await wait(5000);
  expect(screen.getByRole('listitem')).toBeVisible();
  const answers: ((list: OpenQuestion[]) => void)[] = [];
  api.getOpenQuestions.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answers.push(resolve);
      }),
  );
  await wait(15_000);
  expect(api.getOpenQuestions).toHaveBeenCalledTimes(3);
  for (const answer of answers) answer([]);
  await wait();
  api.getOpenQuestions.mockImplementationOnce(() => Promise.reject(new Error('busy')));
  await wait(5000);
  await wait(5000);
  expect(api.getOpenQuestions).toHaveBeenCalledTimes(5);
  unmount();
  await wait(20_000);
  expect(api.getOpenQuestions).toHaveBeenCalledTimes(5);
});

test('out of sight in its own window, it is not read again', async () => {
  const other = document.implementation.createHTMLDocument('sidebar');
  const host = other.body.appendChild(other.createElement('div'));
  Object.defineProperty(other, 'hidden', { configurable: true, value: true });
  await show(host);
  await wait(20_000);
  expect(api.getOpenQuestions).toHaveBeenCalledTimes(1);
  Object.defineProperty(other, 'hidden', { configurable: true, value: false });
  await wait(5000);
  expect(api.getOpenQuestions).toHaveBeenCalledTimes(2);
});

test('turned off, nothing is drawn or asked for, and turning it on reads at once', async () => {
  settings = { showOpenQuestions: false };
  items = [question('a')];
  await show();
  await wait(10_000);
  expect(section()).toBeNull();
  expect(api.getOpenQuestions).not.toHaveBeenCalled();
  await change({});
  expect(screen.getByRole('listitem')).toBeVisible();
  await change({ showOpenQuestions: false });
  expect(section()).toBeNull();
});

test('settings that cannot be read leave it off, and nothing is asked for', async () => {
  settingsFail = true;
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  await show();
  expect(section()).toBeNull();
  expect(api.getOpenQuestions).not.toHaveBeenCalled();
  said.mockRestore();
});
