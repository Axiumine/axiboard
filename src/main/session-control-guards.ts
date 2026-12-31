// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What session-control.ts stands on when something it is given may be missing.

import { narrowed } from '../common/narrow';
import type { ManageSources } from './manage/manage-types';

const absent = (): never => {
  throw new TypeError('The app is not connected');
};

/** For a control that was given no app, as most tests make one: whatever is asked of it fails, and so does the call that asked. */
const ABSENT_APP: ManageSources = {
  ask: absent,
  unread: absent,
  alerts: absent,
  place: absent,
  runningTasks: absent,
  schedules: absent,
  tasksIn: absent,
  killTask: absent,
  confirmations: absent,
  markAgentPrompt: absent,
  holdAgentTask: absent,
  notifications: absent,
  findText: absent,
  activity: absent,
  now: absent,
  changes: absent,
  restoreStar: absent,
  screen: { isLooking: absent, inOwnWindow: absent, hasPendingDiff: absent, send: absent },
  devices: { targets: absent, send: absent },
};

const isText = (value: unknown): value is string => typeof value === 'string';

/** A member's name in its squad. It is written with the squad's id: a member without one is an error. */
const squadNameOf = (name: string | null | undefined): string => narrowed(name, isText, 'a name in a squad');

export { ABSENT_APP, squadNameOf };
