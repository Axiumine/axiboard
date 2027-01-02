// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files that agents wrote over from a board: what each was is kept with the change, so that taking the change back
// puts the file back too, while nobody else has written in it since.
import { textOf, type WidgetData } from '../../../shared/src/workboard/widgets/widget';
import { putBack } from './files';
import { rootOf } from './widgets/files';
import type { WidgetPlace } from './widgets/part';

export interface FileChange {
  /** The widget that shows it, and how it says which file it is. */
  id: string;
  data: WidgetData;
  /** What was in it; null when it was too long to be kept. */
  before: string | null;
  /** The version the change gave it. */
  version: string;
}

/** The characters kept for one change, over all its files. */
const MOST_KEPT = 1_000_000;

/** The changes as they are kept, with no text past the limit. */
export function keptFiles(changes: readonly FileChange[]): FileChange[] {
  let room = MOST_KEPT;
  return changes.map((change) => {
    room -= change.before?.length ?? 0;
    return room < 0 ? { ...change, before: null } : change;
  });
}

function isPutBack(place: WidgetPlace, { data, before, version }: FileChange): boolean {
  try {
    return before !== null && putBack(rootOf(place, data), textOf(data, 'path'), { before, version });
  } catch {
    // Gone, moved, or in a folder that is no longer attached: there is nothing to put back.
    return false;
  }
}

/** Puts the files back, the last written first; the paths of those that were left as they are. */
export function putFilesBack(place: WidgetPlace, changes: readonly FileChange[]): string[] {
  return changes.toReversed().flatMap((change) => (isPutBack(place, change) ? [] : [textOf(change.data, 'path')]));
}
