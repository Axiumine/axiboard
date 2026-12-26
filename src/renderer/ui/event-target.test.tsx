// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// event-target.ts: what a target is, by what it holds, and taking the focus off what has it.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { blurActive, elementOf, isInput, nodeOf } from './event-target';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('an event\'s target', () => {
  test('is a node or an element only when it is one', () => {
    const element = document.createElement('div');
    const text = document.createTextNode('words');
    expect([nodeOf(element), nodeOf(text), nodeOf(window), nodeOf(null)]).toEqual([element, text, null, null]);
    expect([elementOf(element), elementOf(text), elementOf(null)]).toEqual([element, null, null]);
    expect([isInput(document.createElement('input')), isInput(element)]).toEqual([true, false]);
  });
});

describe('blurActive', () => {
  test('takes the focus off the field that has it, and does nothing when nothing has it', () => {
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    blurActive();
    expect(document.activeElement).toBe(document.body);
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(null);
    expect(() => blurActive()).not.toThrow();
  });
});
