// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the git-mq program says when it refuses, as an error of Axiboard's: a code to act on, and words that do not
// name the program's commands.

import { QueueError } from './engine';
import type { QueueErrorCode } from './engine';

/** The first pattern that matches its error output decides. */
const KNOWN: [RegExp, QueueErrorCode, string][] = [
  [/not inside a git repository/i, 'not-a-repo', 'This folder is not in a git repository.'],
  [/invalid (\.mq\.toml|TOML)/i, 'invalid-config', 'The .mq.toml of this repository cannot be read.'],
  [/holds the lock|index\.lock|cannot lock ref/i, 'busy', 'The repository is locked by another operation. Try again when it has finished.'],
  [/uncommitted changes/i, 'dirty', 'Commit the changes of this worktree first.'],
  [/item '[^']*' not found/i, 'not-found', 'The queue has no such entry.'],
  [/already landed/i, 'refused', 'This entry has landed already.'],
  [/currently testing/i, 'refused', 'This entry is being verified now. Wait, or pause the queue.'],
  [/owner window|submit a new item/i, 'refused', 'This entry cannot be taken up again. Submit the commit anew.'],
  [/not an owned quarantined failure/i, 'refused', 'This entry has no failure to claim.'],
];

export function refusal(stderr: string, code: number | null): QueueError {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- fixed phrases, and the one repetition stops at the next quote
  const known = KNOWN.find(([pattern]) => pattern.test(stderr));
  if (known) return new QueueError(known[1], known[2]);
  const said = stderr
    .replace(/^error:\s*/, '')
    .replace(/git[- ]mq/gi, 'the queue')
    .trim()
    .slice(0, 500);
  return new QueueError('failed', said || `The merge queue stopped with exit code ${code}.`);
}
