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

export { rememberPlace } from '../../../../shared/src/editor-tabs-model';
