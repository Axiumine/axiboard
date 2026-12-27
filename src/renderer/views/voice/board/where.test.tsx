// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Show me where" beside the step the user does now: what they are told as it
// waits and looks, and what the main process is told of who gets the picture,
// which has to be in sight before it may be asked for by voice.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { VoicePlanWhere } from '../../../../common/ipc/voice-plan-api';
import { must } from '../../../../../testing/must';
import { mountIsland, unmountIsland } from '../../../app/mount';
import { Where } from './Where';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const PLAN = { id: 'p', revision: 1, hash: 'h1' };
const WHERE: VoicePlanWhere = { apps: ['Notes'], goesTo: 'Claude Code', whyNot: '', looking: null, waits: '', note: '' };
const SEEN = { ...PLAN, where: { stepId: 'step-1', goesTo: 'Claude Code' } };

const api = { voicePlanInSight: vi.fn(() => Promise.resolve()) };
const did = vi.fn();
let place = document.createElement('main');
/** What is over the line that says who gets the picture. */
let over: Element | null = null;

const show = (more: Partial<VoicePlanWhere> = {}) =>
  act(() => {
    mountIsland(place, <Where plan={PLAN} stepId="step-1" where={{ ...WHERE, ...more }} act={did} />, { sync: true });
  });
const pass = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const line = () => must(document.querySelector('.voice-step-note'));
const status = () => must(document.querySelector('[role="status"]')).textContent;
/** What the main process was told since the last time. */
const told = () => {
  const calls = [...api.voicePlanInSight.mock.calls];
  api.voicePlanInSight.mockClear();
  return calls;
};

beforeEach(() => {
  vi.useFakeTimers();
  place = document.createElement('main');
  document.body.replaceChildren(place);
  over = null;
  document.elementFromPoint = () => over ?? line();
  Object.assign(window, { api });
});
afterEach(() => {
  act(() => {
    unmountIsland(place);
  });
  vi.useRealTimers();
  vi.clearAllMocks();
});

test('while it waits for the window the step says what to do, and then that it looks', () => {
  show({ looking: 'Notes', waits: 'Bring "Notes" to the front: Axiboard looks as soon as it is there.' });
  expect(status()).toBe('Bring "Notes" to the front: Axiboard looks as soon as it is there.');
  show({ looking: 'Notes' });
  expect(status()).toBe('Looking at the window of Notes…');
  show({ note: 'It is marked.' });
  expect(status()).toBe('It is marked.');
});

test('that the user can read who gets the picture is said again and again, and taken back when something covers it', () => {
  show();
  expect(told().at(-1)).toEqual([SEEN, true]);
  pass(500);
  expect(told()).toEqual([
    [SEEN, true],
    [SEEN, true],
  ]);
  over = document.body;
  pass(500);
  expect(told()).toEqual([[SEEN, false]]);
  over = null;
  pass(250);
  act(() => {
    unmountIsland(place);
  });
  expect(told()).toEqual([
    [SEEN, true],
    [SEEN, false],
  ]);
});

test('nothing is said of a picture that stays here, nor where nothing can be shown', () => {
  show({ goesTo: null });
  pass(500);
  show({ whyNot: 'It is turned off.' });
  pass(500);
  expect(told()).toEqual([]);
  expect(document.body.textContent).toBe('It is turned off.');
});

test('of the local model the step says that it can be wrong', () => {
  show({ goesTo: null });
  expect(line().textContent).toBe('One picture of its window is looked at by the local model, and stays on this computer. It only marks the place, and presses nothing. It can be wrong: read what is there before you press it.');
  show();
  expect(line().textContent).toBe('One picture of its window, with all it shows, goes to the model of Claude Code. It only marks the place, and presses nothing.');
});

test('for another one who gets it, it is said anew', () => {
  show();
  told();
  show({ goesTo: 'Local network' });
  expect(told()).toEqual([
    [SEEN, false],
    [{ ...PLAN, where: { stepId: 'step-1', goesTo: 'Local network' } }, true],
  ]);
});
