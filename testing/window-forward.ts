// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Module mocks for the tests whose worlds stub the page's globals on window (R23: the code imports
// the modules that define what it used to read by bare name, or through legacy.ts). Each mocked
// export reads window[name] when it is used, so the world's stubs, recorders and state are what
// the code reaches, as they were before. Use them in vi.mock factories:
//
//   vi.mock('../../app/shell/state', async (actual) => (await import('<rel>/testing/window-forward')).stateFromWindow(await actual()));
//   vi.mock('../../app/shell/running', async (actual) => ({ ...(await actual()), ...(await import('<rel>/testing/window-forward')).callsToWindow(['pollActiveSessions']) }));
import { byName, callable } from './must';

type Rec = Record<string, unknown>;

/** The page's window (in vitest's jsdom, not globalThis): where the worlds put their globals. */
const win = (): Rec => byName(window);

/** Functions that call window[name] when called; a missing one gives undefined (legacy.ts callLegacy). */
export function callsToWindow(names: readonly string[]): Rec {
  return Object.fromEntries(
    names.map((name) => [
      name,
      (...args: unknown[]): unknown => {
        const fn = win()[name];
        return typeof fn === 'function' ? callable(fn)(...args) : undefined;
      },
    ]),
  );
}

/** Functions that call window[name] when called; a missing one throws as a bare call of an undefined name. */
export function strictCallsToWindow(names: readonly string[]): Rec {
  return Object.fromEntries(
    names.map((name) => [
      name,
      (...args: unknown[]): unknown => {
        const fn = win()[name];
        if (typeof fn !== 'function') throw new ReferenceError(`${name} is not defined`);
        return callable(fn)(...args);
      },
    ]),
  );
}

/** Values read off window when used (getters on the module object); the module's own until the world puts one there, for a module that reads it as it loads. */
export function valuesFromWindow(target: Rec, names: readonly string[]): Rec {
  for (const name of names) {
    const own = target[name];
    Object.defineProperty(target, name, { get: () => win()[name] ?? own, enumerable: true, configurable: true });
  }
  return target;
}

/** An object whose properties are window's (read and written there): what the code reaches as `app.x`. */
export function windowObject(): Rec {
  return new Proxy<Rec>(
    {},
    {
      get: (_target, name) => (typeof name === 'string' ? win()[name] : undefined),
      set: (_target, name, value: unknown) => {
        if (typeof name === 'string') win()[name] = value;
        return true;
      },
      has: (_target, name) => typeof name === 'string' && name in win(),
    },
  );
}

/** The consts of app/shell/state.ts, the same objects as the page's globals. */
const STATE_CONSTS = ['openSessions', 'pendingSessions', 'searchExcluded', 'attentionSessions', 'responseReadySessions', 'sessionBusyState', 'sessionSubagentState', 'sessionEventTimes', 'ideLostSessions'];

/** app/shell/state.ts over window: `app.x`, the consts and sessionMap() are the world's globals. */
export function stateFromWindow(actual: Rec): Rec {
  const out: Rec = { ...actual, app: windowObject(), sessionMap: () => win().sessionMap };
  return valuesFromWindow(out, STATE_CONSTS);
}

/** An object whose every property is a function calling window[name] when called (undefined when missing, as callLegacy). */
export function callsObjectToWindow(): Rec {
  return new Proxy<Rec>(
    {},
    {
      get: (_target, name) => (typeof name === 'string' ? callsToWindow([name])[name] : undefined),
    },
  );
}

/** views/projects/helpers-island.ts over window: projectHelpers() calls the world's functions. */
export function projectHelpersFromWindow(actual: Rec): Rec {
  return { ...actual, projectHelpers: () => callsObjectToWindow(), projectsUi: () => win().projectsUi };
}
