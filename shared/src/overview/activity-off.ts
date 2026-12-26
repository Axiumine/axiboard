// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// activity-off.ts — what is said where a project keeps nothing of its activity, or not that part of it, and the way to turn it on.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { ActivitySettings } from '../activity-types';
import type { RowButton } from './types';

const ACTIVITY_OFF: Readonly<Record<keyof Pick<ActivitySettings, 'index' | 'cost' | 'review'>, string>> = {
  index: 'Activity is off for this project',
  cost: 'Tokens and cost are off for this project',
  review: 'The review of the harness is off for this project',
};

/** It opens the project's settings where the activity is turned on, and turns nothing on by itself. */
const TURN_ON: RowButton = { label: 'Turn on', action: { op: 'turn-on', what: 'activity' } };

export { ACTIVITY_OFF, TURN_ON };
