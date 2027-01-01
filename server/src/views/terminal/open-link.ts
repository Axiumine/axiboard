// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What opening a link of a terminal does: a file opens in the Files view at its line; a web address goes to the
// clipboard of the user's own terminal, as there is no browser here; a shown interface opens on a screen of its own.
import { genUiIdIn } from '@axiboard/shared/chat/genui';
import { formatTarget, type FileTarget } from '@axiboard/shared/terminal-links';
import { useCopy } from '../../ui/clipboard';
import { useShell } from '../../ui/hooks';
import type { ShownLink } from './link-targets';

/** The view's focus for a file at a place. */
export function placeFocus({ filePath, line, column }: FileTarget): Record<string, string> {
  return { filePath: String(filePath), panel: '1', ...(line ? { line: String(line) } : {}), ...(line && column ? { column: String(column) } : {}) };
}

export function useOpenLink(sessionId: string): (shown: ShownLink) => Promise<void> {
  const { dialogs, navigation } = useShell();
  const copy = useCopy();
  const openFile = (target: FileTarget): void => navigation.open('files.session-file', { sessionId, focusOn: placeFocus(target) });
  /** One of several files that fit a name; asked as the desktop asks. */
  const chosen = async (files: readonly FileTarget[]): Promise<FileTarget | undefined> => {
    const [only] = files;
    if (files.length === 1) return only;
    const picked = await dialogs.pick({ title: 'Open which file?', choices: files.map((file, at) => ({ id: String(at), title: file.label ?? String(file.filePath), detail: formatTarget(file) })) });
    return picked === null ? undefined : files[Number(picked)];
  };
  return async ({ hit, files }) => {
    if (hit.kind === 'web') copy(hit.uri);
    if (hit.kind === 'interface') navigation.open('sessions.interface', { sessionId, focusOn: { id: String(genUiIdIn(hit.uri)) } });
    if (hit.kind !== 'file') return;
    const file = await chosen(files);
    if (file) openFile(file);
  };
}
