// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New Untitled File", from the editor or from anywhere: a tab of the editor of where the user is.
import type { Link } from '../../link/link';
import type { Navigation, ViewTarget } from '../../ui/contract';
import type { Preferences } from '../../ui/preferences';
import { EDITOR_TABS, scopeOfTarget } from './editor-tabs';
import { untitledIn } from './editor-untitled';

function editorOf({ projectId, sessionId }: ViewTarget): string {
  if (sessionId !== undefined) return 'files.session-file';
  return projectId === undefined ? 'files.listed-editor' : 'files.editor';
}

export async function openUntitled({ link, navigation, preferences }: { link: Link; navigation: Pick<Navigation, 'open'>; preferences: Preferences }, target: ViewTarget, folder: string): Promise<void> {
  const taken = new Set((preferences.get(EDITOR_TABS)[scopeOfTarget(target)] ?? []).map((tab) => tab.path));
  const filePath = await untitledIn(link, folder, taken);
  const { projectId, sessionId, folder: shown } = target;
  const place = { ...(projectId === undefined ? {} : { projectId }), ...(sessionId === undefined ? {} : { sessionId }), ...(shown === undefined ? {} : { folder: shown }) };
  navigation.open(editorOf(target), { ...place, focusOn: { filePath, panel: '1', untitled: '1' } });
}
