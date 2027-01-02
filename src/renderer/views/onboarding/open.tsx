// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opens the first steps: by themselves at the start of the app, once (src/main/onboarding.ts says to whom), and from
// Settings › Application.
import type { FirstSteps } from '../../../common/ipc/onboarding-api';
import { fieldsOf } from '../../../common/unknown-values';
import { optionalApi } from '../../state/optional-api';
import { openInBody } from '../dialogs/open-in-body';
import { Onboarding } from './Onboarding';

let isOpen = false;

/** One at a time. Closed, they are not shown by themselves any more. `isFirstTime`: they open by themselves, which is the only time a permission mode is suggested. */
export async function openFirstSteps(steps: FirstSteps, isFirstTime = false): Promise<void> {
  if (isOpen) return;
  isOpen = true;
  const saved = fieldsOf(await window.api.getSetting('global'));
  openInBody(
    (shut) => (
      <Onboarding
        steps={steps}
        saved={saved}
        isFirstTime={isFirstTime}
        close={() => {
          if (!isOpen) return;
          isOpen = false;
          shut();
          void window.api.endFirstSteps();
        }}
      />
    ),
    { holdsFocus: true },
  );
}

/** Where there is no dictation, an install from before has nothing new to see. */
async function hasDictation(): Promise<boolean> {
  return (await window.api.getSpeech())?.unavailable === null;
}

/** Called once the app has opened again what the user was at (app/shell/init.ts). */
export async function showFirstSteps(): Promise<void> {
  const steps = await optionalApi()?.getFirstSteps?.();
  if (!steps) return;
  if (steps === 'all' || (await hasDictation())) await openFirstSteps(steps, true);
  else await window.api.endFirstSteps();
}
