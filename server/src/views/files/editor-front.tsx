// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the palette offers of the editor, whatever view is on screen: "New Untitled File", in the folder the user is in,
// and the files with unsaved changes, as the desktop's Files tab lists them.
import { homedir } from 'node:os';
import { useContext, type ReactNode } from 'react';
import { useCommands } from '../../ui/command-registry';
import type { FrontProps } from '../../ui/contract';
import { messageOf, useShell, type Shell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { PreferencesContext } from '../../ui/preferences';
import { draftNote, listDrafts } from './editor-drafts';
import { openUntitled } from './editor-new';
import { openAskedPath } from './open-path';

async function showUnsaved({ link, dialogs, navigation }: Pick<Shell, 'link' | 'dialogs' | 'navigation'>): Promise<void> {
  const drafts = await listDrafts(link);
  if (!drafts.length) {
    dialogs.notice('No file has unsaved changes');
    return;
  }
  const choices = drafts.map((draft) => ({ id: draft.filePath, title: plainText(draft.filePath), detail: draftNote(draft) }));
  const filePath = await dialogs.pick({ title: 'Unsaved changes', choices });
  if (filePath !== null) navigation.open('files.listed-editor', { focusOn: { filePath, panel: '1' } });
}

export function FilesFront({ target, data, where = target }: FrontProps): ReactNode {
  const { link, navigation, dialogs } = useShell();
  const preferences = useContext(PreferencesContext);
  const folder = where.folder ?? data.projects.find((project) => project.id === where.projectId)?.root ?? homedir();
  const open = (): void => {
    openUntitled({ link, navigation, preferences }, where, folder).catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
  };
  const unsaved = (): void => {
    showUnsaved({ link, dialogs, navigation }).catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
  };
  useCommands([
    { id: 'new-untitled-file', label: 'New Untitled File', group: 'Files', run: open },
    { id: 'unsaved-files', label: 'Files with Unsaved Changes…', group: 'Files', run: unsaved },
    { id: 'open-file-path', label: 'Open File by Path…', group: 'Files', run: () => void openAskedPath({ link, dialogs, navigation }) },
  ]);
  return null;
}
