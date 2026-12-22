// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a repeating task waits for before it starts: any one of these signals. Pure, no I/O.
import { fieldsOf } from '../../common/unknown-values';

interface Condition {
  /** A branch head, local or on the remote, with a commit not seen before. */
  commits: boolean;
  /** A commit with a check that has newly failed. */
  checks: boolean;
  /** An open pull or merge request updated since the last look. */
  pulls: boolean;
  /** A command whose output changes, or null. */
  command: string | null;
}

/** The condition as it is saved, or null when it names no signal. Its keys keep one order: the saved JSON is compared. */
function normalizeCondition(value: unknown): Condition | null {
  const given = fieldsOf(value);
  const condition: Condition = {
    commits: given.commits === true,
    checks: given.checks === true,
    pulls: given.pulls === true,
    command: (typeof given.command === 'string' && given.command.trim()) || null,
  };
  return condition.commits || condition.checks || condition.pulls || condition.command ? condition : null;
}

export { normalizeCondition };
export type { Condition };
