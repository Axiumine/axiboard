// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a row of a session's file browser, with the desktop's words: '.' or a right click.
import type { TreeRow } from '@axiboard/shared/files-tree';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import { useContext } from 'react';
import { attempt } from '../../ui/attempt';
import type { Choice } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { PreferencesContext } from '../../ui/preferences';
import { openWith } from './open-with';

type Item = Choice & { readonly run: () => unknown };

interface SessionRows {
  readonly root: string;
  /** '' for a session of no project. */
  readonly projectId: string;
  readonly open: (row: TreeRow) => void;
  readonly copy: (text: string) => unknown;
  /** Rename and Move to Trash of a row: that of the menu, which a right click may open on another than the cursor's. */
  readonly changesOf: (entry: FileEntry) => { readonly rename: () => void; readonly trash: () => void };
}

/** Opens the menu of the entry the cursor is on; nothing where there is none. */
export function useRowMenu({ root, projectId, open, copy, changesOf }: SessionRows): (entry: FileEntry | undefined) => void {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  const show = async (entry: FileEntry): Promise<void> => {
    const path = `${root}/${entry.relativePath}`;
    const editor = (): void => open({ entry, depth: 0 });
    const isFile = entry.type === 'file';
    const folder = path.slice(0, path.lastIndexOf('/'));
    const file: Item[] = [
      { id: 'open-with', title: 'Open With…', run: () => openWith({ link, dialogs, navigation, preferences }, { path, folder, projectId, viewable: entry.viewable }, editor) },
      { id: 'who', title: 'Who changed it', run: () => navigation.open('agents.who', { focusOn: { filePath: path } }) },
    ];
    const changes = changesOf(entry);
    const items: Item[] = [
      { id: 'open', title: isFile ? 'Open in editor / preview' : 'Open folder', run: editor, ...(isFile && !entry.viewable ? { disabled: true } : {}) },
      ...(isFile ? file : []),
      { id: 'copy', title: 'Copy path', run: () => copy(path) },
      { id: 'copy-relative', title: 'Copy relative path', run: () => copy(entry.relativePath) },
      { id: 'rename', title: 'Rename…', run: changes.rename },
      { id: 'trash', title: 'Move to Trash…', run: changes.trash },
    ];
    const picked = await dialogs.pick({ title: plainText(entry.name), choices: items });
    const chosen = items.find((one) => one.id === picked);
    await attempt(dialogs, () => Promise.resolve(chosen?.run()));
  };
  return (entry) => {
    if (entry) void show(entry);
  };
}
