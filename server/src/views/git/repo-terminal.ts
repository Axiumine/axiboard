// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A terminal in a repository, as the History's button of the desktop opens one, and the interactive rebase: its command
// is put at the prompt of such a terminal and never run, so that the user reads it and presses Enter.
import { splitVcsId } from '@axiboard/shared/vcs-id';
import type { Link } from '../../link/link';
import type { Dialogs, Navigation } from '../../ui/contract';
import type { Preferences } from '../../ui/preferences';
import { insertText } from '../../ui/session-input';
import { starting } from '../session-overview/holding';
import { launch, rememberStart } from '../sessions/start-again';

interface TerminalDeps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly preferences: Preferences;
}

interface Place {
  /** The project's id, scoped to Mercurial when its views are on it. */
  readonly id: string;
  readonly folder: string;
}

/** Starts a terminal in the folder and shows it. Throws the engine's words. */
export async function openRepoTerminal({ link, navigation, preferences }: TerminalDeps, { id, folder }: Place): Promise<string> {
  const { projectId } = splitVcsId(id);
  const spec = { mode: 'new', projectPath: folder, projectId, runtime: 'terminal' };
  const sessionId = await starting(link, () => launch(link, spec, 'Could not start the terminal'));
  rememberStart(preferences, sessionId, spec);
  navigation.open('terminal.live', { projectId, sessionId });
  return sessionId;
}

const READ_IT = 'The command is at the prompt of a new terminal: read it, then press Enter.';

/** Answers why there is none; null once the terminal is open, with the command at its prompt and on the clipboard. */
export async function interactiveRebase(deps: TerminalDeps & { readonly copy: (text: string) => unknown }, at: Place, params: Readonly<Record<string, unknown>>): Promise<string | null> {
  const answer = await deps.link.request('run-git-graph-action', at.id, at.folder, 'rebaseInteractive', params);
  const { command } = answer;
  if (!command) return answer.error || 'Could not write the command of the rebase.';
  const sessionId = await openRepoTerminal(deps, at);
  // On the clipboard too, as the desktop's button copies it: what holds the typing is said, and the command is not lost.
  deps.copy(command);
  if (await insertText(deps, { current: sessionId, cli: 'the terminal' }, command)) deps.dialogs.notice(READ_IT);
  return null;
}
