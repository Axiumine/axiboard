// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One step of a start, on its own: the page installs forty parts and the shell
// starts ten more, and a throw in one used to skip every part after it (an empty
// sidebar, nothing restored, and nothing said). A step that throws is reported
// to the log with its name, and the next one runs.
import { reportError } from './report-error';

/** Runs `run`; a throw is reported under `name` and goes no further. */
export function step(name: string, run: () => unknown): void {
  try {
    run();
  } catch (error) {
    reportError('step', error, name);
  }
}

/** The same for a step that waits: a rejection is reported, and the caller goes on to its next step. It says whether the step went well. */
export async function stepAsync(name: string, run: () => unknown): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    reportError('step', error, name);
    return false;
  }
}
