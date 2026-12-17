// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A step of a start that fails on its own (step.ts): reported under its name, and the next one runs.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { step, stepAsync } from './step';

const w = window as unknown as { api?: { reportPageError?: (entry: unknown) => void } };
const sent: { kind: string; where: string; message: string }[] = [];

beforeEach(() => {
  sent.length = 0;
  w.api = { reportPageError: (entry) => { sent.push(entry as (typeof sent)[number]); } };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  delete w.api;
  vi.restoreAllMocks();
});

describe('step', () => {
  test('runs the step, and says nothing when it goes well', () => {
    const run = vi.fn();
    step('fine', run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(sent).toEqual([]);
  });

  test('a throw is reported under the name of the step, and the next step runs', () => {
    const order: string[] = [];
    step('first', () => { order.push('first'); throw new Error('no sidebar'); });
    step('second', () => order.push('second'));
    expect(order).toEqual(['first', 'second']);
    expect(sent).toEqual([expect.objectContaining({ kind: 'step', where: 'first', message: 'no sidebar' })]);
  });
});

describe('stepAsync', () => {
  test('waits for the step, and reports a rejection and a throw alike', async () => {
    expect(await stepAsync('waits', () => Promise.resolve())).toBe(true);
    expect(sent).toEqual([]);
    expect(await stepAsync('rejects', () => Promise.reject(new Error('no terminal')))).toBe(false);
    expect(await stepAsync('throws', () => { throw new Error('no restore'); })).toBe(false);
    expect(sent.map(({ where, message }) => [where, message])).toEqual([['rejects', 'no terminal'], ['throws', 'no restore']]);
  });
});
