// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// list-env.ts: what the project list reads of the page: the session row components, the environment (the page's own, or the one a
// test gives) and the stand-ins of a test for the functions the list's sections call by name.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { partly, unchecked } from '../../../../testing/stand-in';

type Env = typeof import('./list-env');
const load = async (): Promise<Env> => {
  vi.resetModules();
  return import('./list-env');
};

beforeEach(() => {
  vi.resetModules();
});

describe('the session row components', () => {
  test('cannot be read before the page installs them, and are the ones it gave after', async () => {
    const env = await load();
    expect(() => env.sessionRowViews()).toThrow(ReferenceError);
    const views = partly({ SessionRow: () => null, ArchivedSection: () => null });
    env.setSessionRowViews(views);
    expect(env.sessionRowViews()).toBe(views);
  });
});

describe('the environment', () => {
  test('is the page\'s, read when used, and a page that has not installed the list has none', async () => {
    const env = await load();
    expect(() => env.E.searchMatchIds).toThrow('the project list is not installed');
    env.setPageListEnv(unchecked({ searchMatchIds: 'rows' }));
    expect(env.E.searchMatchIds).toBe('rows');
  });

  test('can be replaced for a test, and gives back the one it replaced', async () => {
    const env = await load();
    env.setPageListEnv(unchecked({ searchMatchIds: 'page' }));
    const before = env.setListEnv(unchecked({ searchMatchIds: 'test' }));
    expect(env.E.searchMatchIds).toBe('test');
    expect(env.setListEnv(before)).toEqual({ searchMatchIds: 'test' });
    expect(env.E.searchMatchIds).toBe('page');
  });
});

describe('standIn', () => {
  test('is the function itself on the page', async () => {
    const env = await load();
    const fn = vi.fn();
    expect(env.standIn('draw', fn)).toBe(fn);
  });

  test('is the stand-in a test gave for the name, or the function for any other', async () => {
    const env = await load();
    const fn = vi.fn();
    const stub = vi.fn();
    const lookup = (name: string): ((...args: never[]) => unknown) | undefined => (name === 'draw' ? stub : undefined);
    expect(env.setStandIns(lookup)).toBeNull();
    expect(env.standIn('draw', fn)).toBe(stub);
    expect(env.standIn('other', fn)).toBe(fn);
    expect(env.setStandIns(null)).toBe(lookup);
    expect(env.standIn('draw', fn)).toBe(fn);
  });
});
