// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who may be shown a picture of a window: those that take it without a file,
// as what the screen shows is never written to the disk.

import { providerLabel, type WorkChoice } from '../../../shared/src/settings-work';

const NO_MODEL = 'There is no local model to look at the window. Choose one in Settings › Voice, or let Claude Code do it, in Settings › CLIs & sessions.';
const onDisk = (provider: string): string => `${providerLabel(provider)} can read a picture only from a file, and Axiboard never saves what your screen shows.`;
const TAKE_PICTURES = new Set(['local', 'claude']);

/** Why who the user chose cannot look at a window, for the user, with `instead`: whom to choose; '' when they can. */
export function whyNoPictures({ provider, model }: Pick<WorkChoice, 'provider' | 'model'>, instead: string): string {
  if (provider === 'local' && !model) return NO_MODEL;
  return TAKE_PICTURES.has(provider) ? '' : `${onDisk(provider)} ${instead}`;
}
