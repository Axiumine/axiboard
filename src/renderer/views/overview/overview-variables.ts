// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page variables and constants of the Session Overview (overview.ts) that the tests' page names publish.
import { OV_GAP, OV_GROUP_GAP, OV_ICONS, OV_MIN_CARD_HEIGHT, OV_REFRESH_MS, OV_WORKTREE_PATH, ovScopes, ovState, vars } from './overview-state';

interface PageVariable<T> {
  get(): T;
  set(value: T): void;
}
// What a test's world assigns is the variable's: its page names are declared with these types.
const variable = <T>(get: () => T, set: (value: T) => void): PageVariable<T> => ({ get, set });

/** The `let`s other scripts read and assign, as accessors bound to the page's variables. */
export const variables: Record<string, PageVariable<unknown>> = {
  overviewPrefs: variable(
    () => vars.prefs,
    (value) => {
      vars.prefs = value;
    },
  ),
  overviewScope: variable(
    () => vars.scope,
    (value) => {
      vars.scope = value;
    },
  ),
  sessionOverviewReady: variable(
    () => vars.ready,
    (value) => {
      vars.ready = value;
    },
  ),
  overviewLifecycle: variable(
    () => vars.lifecycle,
    (value) => {
      vars.lifecycle = value;
    },
  ),
};

/** The constants and the state object the classic script declared. */
export const constants = {
  OV_GAP,
  OV_GROUP_GAP,
  OV_REFRESH_MS,
  OV_MIN_CARD_HEIGHT,
  OV_ICONS,
  OV_WORKTREE_PATH,
  ovState,
  ovScopes,
};
