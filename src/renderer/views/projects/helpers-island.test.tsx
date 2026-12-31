// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// helpers-island.ts: the page's project helpers, installed once and read when called: the environment they read, the state of the
// Projects view, and the one object the other modules call.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { callArg, callsOf, must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { fieldsOf } from '../../../common/unknown-values';

const mocks = vi.hoisted(() => ({
  createHoverPreview: vi.fn(),
  createProjectHelpers: vi.fn(),
  sessionRowViewsOf: vi.fn(),
  setSessionRowViews: vi.fn(),
  createSessionLaunches: vi.fn(),
  createProjectsUi: vi.fn(),
}));

vi.mock('./hover-preview', () => ({ createHoverPreview: mocks.createHoverPreview }));
vi.mock('./helpers', () => ({ createProjectHelpers: mocks.createProjectHelpers, sessionRowViewsOf: mocks.sessionRowViewsOf }));
vi.mock('./list-env', () => ({ setSessionRowViews: mocks.setSessionRowViews }));
vi.mock('./session-launches', () => ({ createSessionLaunches: mocks.createSessionLaunches }));
vi.mock('./ui-state', () => ({ createProjectsUi: mocks.createProjectsUi }));

type Island = typeof import('./helpers-island');
const load = async (): Promise<Island> => {
  vi.resetModules();
  return import('./helpers-island');
};

const ui = { selectedProjectId: null };
const launches = { launch: vi.fn() };
const hover = { hover: vi.fn() };
const helpers = { find: vi.fn() };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.createProjectsUi.mockReturnValue(ui);
  mocks.createSessionLaunches.mockReturnValue(launches);
  mocks.createHoverPreview.mockReturnValue(hover);
  mocks.createProjectHelpers.mockReturnValue(helpers);
  mocks.sessionRowViewsOf.mockReturnValue({ SessionRow: 'row' });
});

describe('before the page installs the helpers', () => {
  test('the state of the Projects view and the helpers cannot be read', async () => {
    const island = await load();
    expect(() => island.projectsUi()).toThrow(ReferenceError);
    expect(() => island.projectHelpers()).toThrow('projectHelpers is not installed');
  });
});

describe('installProjectHelpers', () => {
  test('builds the state, the launches, the hover preview and the helpers, and hands the row components to the list', async () => {
    const island = await load();
    expect(island.installProjectHelpers()).toBe(helpers);
    expect(island.projectsUi()).toBe(ui);
    const { forgetProjectSessionState, ...installed } = island.projectHelpers();
    expect(installed).toEqual({ ...helpers, ...launches, ...hover });
    expect(typeof forgetProjectSessionState).toBe('function');
    const env = callArg(mocks.createSessionLaunches, 0, 0);
    // The environment is a proxy that throws until the page sets its own: compare by identity only (a failing `toBe` would read it).
    expect(callArg(mocks.createHoverPreview, 0, 0)).toBe(env);
    const [helpersEnv, givenLaunches, givenHover] = must(callsOf(mocks.createProjectHelpers)[0]);
    expect(helpersEnv).toBe(env);
    expect(givenLaunches).toBe(launches);
    expect(givenHover).toBe(hover);
    expect(mocks.sessionRowViewsOf).toHaveBeenCalledWith(helpers);
    expect(mocks.setSessionRowViews).toHaveBeenCalledWith({ SessionRow: 'row' });
  });

  test('a session whose terminal is destroyed is forgotten by the helpers and by each part that asked, once', async () => {
    const forgetOwn = vi.fn();
    mocks.createProjectHelpers.mockReturnValue({ ...helpers, forgetProjectSessionState: forgetOwn });
    const island = await load();
    const asked = vi.fn();
    island.onSessionForgotten(asked);
    island.onSessionForgotten(asked);
    island.installProjectHelpers();
    island.projectHelpers().forgetProjectSessionState('s1');
    expect(forgetOwn).toHaveBeenCalledWith('s1');
    expect(callsOf(asked)).toEqual([['s1']]);
  });

  test("gives the helpers an environment that is read from the page's own, when they use it", async () => {
    const island = await load();
    island.installProjectHelpers();
    const env = fieldsOf(callArg(mocks.createSessionLaunches, 0, 0));
    expect(() => env.showArchived).toThrow('the project helpers environment is not installed');
    island.setPageHelpersEnv(unchecked({ showArchived: true, refreshProjectViews: 'refresh' }));
    expect(env.showArchived).toBe(true);
    expect(env.refreshProjectViews).toBe('refresh');
  });
});

test('before the island is installed there is no Projects view state to read, and no error', async () => {
  vi.resetModules();
  const island = await import('./helpers-island');
  expect(island.projectsUiIfAny()).toBeNull();
});
