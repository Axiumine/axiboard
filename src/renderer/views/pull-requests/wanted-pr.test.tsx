// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull request asked for from elsewhere (wanted-pr.ts): the view opens its row and brings it in sight, and the list read
// after that has the last word on whether it is still open.
// Run: npx vitest run src/renderer/views/pull-requests/wanted-pr.test.tsx
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { showWantedPr, wantPr } from './wanted-pr';

const REPO = '/demo';
let projects = 0;
let P = '';
const onGone = vi.fn();
const show = vi.fn<(number: number) => void>();
const say = vi.fn<(text: string) => void>();
const rows = (numbers: number[] | null, truncated = false) => ({ open: numbers && { items: numbers.map((number) => ({ number })), truncated }, show, say });

beforeEach(() => {
  vi.clearAllMocks();
  P = `p${++projects}`;
  wantPr(P, REPO, { number: 7, onGone });
});

test('nothing is done where none was asked for', () => {
  expect(showWantedPr(P, '/other', false, rows([7]))).toBe(false);
  expect(show).not.toHaveBeenCalled();
});

test('it is brought in sight once, from the list as it is known; then the list that was read again ends it', () => {
  expect(showWantedPr(P, REPO, false, rows([6, 7]))).toBe(true);
  expect(showWantedPr(P, REPO, false, rows([6, 7]))).toBe(true);
  expect(show.mock.calls).toEqual([[7]]);
  expect(showWantedPr(P, REPO, true, rows([6, 7]))).toBe(true);
  expect(show).toHaveBeenCalledTimes(1);
  expect(say).not.toHaveBeenCalled();
  expect(onGone).not.toHaveBeenCalled();
  expect(showWantedPr(P, REPO, true, rows([6, 7]))).toBe(false);
});

test('one that comes only with the new list is brought in sight then', () => {
  showWantedPr(P, REPO, false, rows(null));
  showWantedPr(P, REPO, false, rows([6]));
  expect(show).not.toHaveBeenCalled();
  expect(say).not.toHaveBeenCalled();
  showWantedPr(P, REPO, true, rows([6, 7]));
  expect(show.mock.calls).toEqual([[7]]);
});

describe('what is said once the list was read, or could not be', () => {
  test.each<[string, true | { error: string | null }, ReturnType<typeof rows>, { text: string | null; gone: number }]>([
    ['it is not open any more', true, rows([6]), { text: '#7 is no longer open.', gone: 1 }],
    ['the list is too long to know', true, rows([6], true), { text: '#7 is not among the pull requests listed here.', gone: 1 }],
    ['the list could not be read again, with a reason', { error: 'No network.' }, rows([6, 7]), { text: '#7 may have changed, as the pull requests could not be read again. No network.', gone: 0 }],
    ['the same without a reason', { error: null }, rows([6]), { text: '#7 may have changed, as the pull requests could not be read again.', gone: 0 }],
    ['a list that was never read says why in its place', { error: 'No network.' }, rows(null), { text: null, gone: 0 }],
  ])('%s', (_name, wasRead, list, { text, gone }) => {
    showWantedPr(P, REPO, wasRead, list);
    expect(say.mock.calls).toEqual(text === null ? [] : [[text]]);
    expect(onGone).toHaveBeenCalledTimes(gone);
    expect(showWantedPr(P, REPO, wasRead, list)).toBe(false);
  });
});

test('it waits for a view that is not on screen yet, and is forgotten once a view that showed it is left', () => {
  expect(showWantedPr(P, REPO, false, null)).toBe(false);
  expect(showWantedPr(P, REPO, false, rows([7]))).toBe(true);
  expect(showWantedPr(P, REPO, false, null)).toBe(false);
  expect(showWantedPr(P, REPO, false, rows([7]))).toBe(false);
});
