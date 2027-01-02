// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first steps in Axiboard (views/onboarding): who sees them, and that they were seen. An install that is new gets all
// of them (db-schema.ts marks it when it makes the database), one from before only what is new to it, the voice. Each once:
// closing them is enough, there or on a paired device, which has the same steps but the pairing of a phone
// (remote-first-steps.ts). AXIBOARD_ONBOARDING=off shows them to nobody, for the tests that drive the app.
import type { FirstSteps } from '../common/ipc/onboarding-api';
import { isAppPage, type PageEvent } from './ipc/app-page';
import type { IpcMainLike, Wrappers } from './ipc/handler-types';
import { offerFirstSteps } from './remote-first-steps';

/** The setting: 'new' from the first start until the steps are closed, then 'done'. */
const KEY = 'onboarding';

export interface OnboardingDeps {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  env?: Readonly<Record<string, string | undefined>>;
}

function stepsToShow({ getSetting, env = process.env }: OnboardingDeps): FirstSteps | null {
  const kept = getSetting(KEY);
  if (kept === 'done' || env.AXIBOARD_ONBOARDING === 'off') return null;
  return kept === 'new' ? 'all' : 'voice';
}

/** They were closed, and are not shown again by themselves. */
const endSteps = ({ setSetting }: Pick<OnboardingDeps, 'setSetting'>): void => {
  setSetting(KEY, 'done');
};

/**
 * The same two for Axiboard Server, whose interface is no page of a window: the handlers below refuse it.
 * @public Axiboard Server asks (server/src/engine/desktop.cjs), by a path knip does not follow.
 */
export function firstStepsOf(deps: OnboardingDeps): { show: () => FirstSteps | null; end: () => void } {
  return {
    show: () => stepsToShow(deps),
    end: () => endSteps(deps),
  };
}

export function registerOnboarding(ipcMain: IpcMainLike, { guardedEvent }: Pick<Wrappers, 'guardedEvent'>, deps: OnboardingDeps): void {
  offerFirstSteps({ steps: () => stepsToShow(deps), end: () => endSteps(deps) });
  ipcMain.handle(
    'get-first-steps',
    guardedEvent((event: PageEvent | null) => (isAppPage(event) ? stepsToShow(deps) : null)),
  );
  ipcMain.handle(
    'end-first-steps',
    guardedEvent((event: PageEvent | null) => {
      if (isAppPage(event)) endSteps(deps);
    }),
  );
}
