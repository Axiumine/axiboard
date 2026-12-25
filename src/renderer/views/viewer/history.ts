// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The places Go Back and Go Forward step through, and the ones last edited,
// shared by the files of one editor's tabs.
import type { EditorHooks } from '../../editor/prefs';

/** A place in a file, 1-based (Go Back and Go Forward keep these). */
export interface ViewerPlace {
  filePath: string;
  line?: number;
  column?: number;
}

/** The places before and after this one, and the edited ones (the latest last). */
export interface ViewerHistory {
  back: ViewerPlace[];
  forward: ViewerPlace[];
  edits: NonNullable<EditorHooks['edits']>;
}

const MAX_BACK = 50;

/** Before a jump: `here` goes on the Back list, and Forward is forgotten. */
export function rememberPlace({ back, forward }: ViewerHistory, here: ViewerPlace | null): void {
  if (!here) return;
  const last = back.at(-1);
  if (last?.filePath !== here.filePath || last.line !== here.line) back.push(here);
  if (back.length > MAX_BACK) back.shift();
  forward.length = 0;
}
