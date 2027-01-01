// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents add where text and files are on screen, as the desktop's menus of a selection and of a file: "Ask an
// agent" about the selected text, and "Who changed it".
import { useCommands } from '../../ui/command-registry';
import type { KeyBinding, Navigation, ViewTarget } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { editableText } from '../../ui/plain-text';

/** The key of "Who changed it" in a list of files, for the file at `filePath`; '' for a row that is no file. */
export function whoKeys(navigation: Pick<Navigation, 'open'>, filePath: string): KeyBinding {
  const run = (): void => {
    if (filePath) navigation.open('agents.who', { focusOn: { filePath } });
  };
  return { key: 'b', label: 'who changed it', run };
}

/** "Ask an agent" about a text of `about`: a session, or a project's file. */
function askAbout(navigation: Pick<Navigation, 'open'>, { sessionId, projectId }: ViewTarget, selected: string): void {
  const text = editableText(selected);
  const from: Record<string, string> = sessionId ? { from: sessionId } : {};
  navigation.open('agents.ask', { ...(projectId ? { projectId } : {}), focusOn: { ...from, ...(text.trim() ? { text } : {}) } });
}

/** In the palette while a session's terminal is in front: a question about the text selected in it. */
export function useAskSelection(offered: boolean, sessionId: string, read: () => string): void {
  const { link, navigation } = useShell();
  const run = (): void => askAbout(navigation, { sessionId }, read());
  // Named as the terminal's own commands, which are about the program on screen and not about the session's list.
  useCommands(offered && link.has('get-agents') ? [{ id: 'terminal-ask', label: 'Ask an agent about the selected text', group: 'Session', run }] : []);
}

export interface EditedFile {
  readonly path: string;
  /** What the editor was opened for: its session or its project. */
  readonly about: ViewTarget;
  /** The text selected now. */
  readonly selected: () => string;
}

/** For the file being edited: its two commands, and the key that asks. */
export function useFileAgents(focused: boolean, { path, about, selected }: EditedFile): KeyBinding[] {
  const { link, navigation } = useShell();
  const ask = (): void => askAbout(navigation, about, selected());
  const asks = link.has('get-agents');
  const who = link.has('get-file-sessions');
  useCommands(focused ? [...(asks ? [{ id: 'file-ask', label: 'Ask an agent about the selected text', group: 'File', run: ask }] : []), ...(who ? [{ id: 'file-who', label: 'Who changed it', group: 'File', run: () => navigation.open('agents.who', { focusOn: { filePath: path } }) }] : [])] : []);
  return asks ? [{ key: 'ctrl+g', label: 'ask an agent', run: ask }] : [];
}
