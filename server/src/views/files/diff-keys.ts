// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of a diff whose files are on this computer: who changed the one in front (and "Ask why", on that page), and
// open it at its changed line, in the editor. Where the diff is of a file that can be edited in place, `e` does that.
//
//   const keys = useDiffFileKeys({ folder, projectId });
//   <DiffView diff={diff} keys={keys} focused={focused} />
import type { KeyBinding } from '../../ui/contract';
import type { DiffPlace } from '../../ui/diff-view';
import { useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { whoKeys } from '../agents/file-agents';

export interface DiffFiles {
  /** The folder the paths of the diff are of. */
  readonly folder: string;
  readonly projectId: string;
  /** Edits the file of the diff where it is, from this line. */
  readonly edit?: ((line: number) => void) | null | undefined;
}

export function useDiffFileKeys({ folder, projectId, edit }: DiffFiles): (place: () => DiffPlace | null) => KeyBinding[] {
  const { link, dialogs, navigation } = useShell();
  const fullPath = (path: string): string => (path ? `${folder}/${path}` : '');
  const open = ({ path, line, deleted }: DiffPlace): void => {
    if (edit) edit(line);
    else if (deleted) dialogs.notice(`${plainText(path)} is deleted here: there is nothing to open.`);
    else if (path) navigation.open('files.editor', { projectId, folder, focusOn: { filePath: fullPath(path), panel: '1', line: String(line) } });
  };
  return (place) => {
    const here = (): void => {
      const found = place();
      if (found) open(found);
    };
    const who = (): void => whoKeys(navigation, fullPath(place()?.path ?? '')).run();
    const opens = edit || link.has('read-project-file') ? [{ key: 'e', label: edit ? 'edit' : 'open file', run: here }] : [];
    const asks = link.has('get-file-sessions') ? [{ key: 'b', label: 'who changed it', run: who }] : [];
    return [...opens, ...asks];
  };
}
