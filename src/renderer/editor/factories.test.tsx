// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a save says of a kind of line end the user picked in an editor: asked of the page's editor, when it has one.
import { afterEach, describe, expect, test } from 'vitest';
import { eolChosen, eolChosenArgs, eolChosenFields } from './factories';

afterEach(() => {
  Reflect.deleteProperty(window, 'cmEolChosen');
});

describe('a kind of line end the user picked', () => {
  test('is none in a page without the editor', () => {
    expect(eolChosen({})).toBe(false);
    expect(eolChosenArgs({})).toEqual([]);
    expect(eolChosenFields({})).toEqual({});
  });

  test('is said as the editor says it, for the view asked about', () => {
    const chosen = {};
    Reflect.set(window, 'cmEolChosen', (view: unknown) => view === chosen);
    expect(eolChosen(chosen)).toBe(true);
    expect(eolChosenArgs(chosen)).toEqual([true]);
    expect(eolChosenFields(chosen)).toEqual({ eolChosen: true });
    expect(eolChosen({})).toBe(false);
    expect(eolChosenArgs(null)).toEqual([]);
    expect(eolChosenFields(undefined)).toEqual({});
  });
});
