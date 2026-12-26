// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the changes of update_sessions, update_project and undo_change answer.
import type { Values } from './change-log';

/** A change that was made: the values before and after it, and the project it was in. */
export interface Made {
  before: Values;
  after: Values;
  targetProjectId: string | null;
}

/** One change tried: made, not needed, or why it was refused. */
export type Applied = Made | { error: string } | { unchanged: true };
