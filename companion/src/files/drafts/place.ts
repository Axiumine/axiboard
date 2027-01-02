// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { DraftPlace } from '@axiboard/shared/remote/dto-drafts';

import { joinPath } from '../computer-path';
import type { FileSource } from '../file-source';

/** The file as the computer's drafts name it; null for a file of this device, which the computer knows nothing of. */
export function draftPlace(source: FileSource): DraftPlace | null {
  if (source.kind === 'project') return { root: source.root, relativePath: source.path };
  return source.kind === 'listed' ? { listed: source.filePath } : null;
}

/** What the copy kept on this device is found by: the computer and the file's path there, however it was opened. */
export function draftKey(source: FileSource, computer: string | undefined): string {
  if (source.kind === 'local') return `local|${source.uri}`;
  return `${computer ?? ''}|${source.kind === 'listed' ? source.filePath : joinPath(source.root, source.path)}`;
}

/** Whether two texts differ in their line breaks at most: an editor gives them all back as LF. */
export function sameText(a: string, b: string): boolean {
  return a === b || a.replace(/\r\n?/g, '\n') === b.replace(/\r\n?/g, '\n');
}
