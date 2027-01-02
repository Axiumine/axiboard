// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Going from a row to a symbol's page or to its file, and asking an agent about a folder's graph.
import { relInFolder } from '@axiboard/shared/knowledge-ask';
import type { Dialogs, Navigation } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import type { Link } from '../../link/link';
import { askAgent, ensureIgnoreFile } from './actions';
import type { Asked, Launch } from './actions';
import type { FolderTarget } from './data';
import type { Row } from './rows';
import { useRun } from './use-actions';

/** Opens a file of the folder in Files, at a line when there is one; nothing for a file outside the folder. */
export function openInFiles(navigation: Navigation, at: FolderTarget, file: string, line = 0): void {
  const path = relInFolder(at.folder, file);
  if (!path) return;
  navigation.open('files.editor', { ...at, focusOn: { path, ...(line > 0 ? { line: String(line) } : {}) } });
}

/** Opens what a row names: a symbol's page, or a file in Files. A row may be about another folder than the one shown. */
export function useOpenRow(projectId: string, folder: string): (row: Row) => void {
  const { navigation } = useShell();
  return (row) => {
    const at = { projectId, folder: row.folder ?? folder };
    if (row.qn) navigation.open('knowledge.symbol', { ...at, focusOn: { name: row.qn } });
    else if (row.file) openInFiles(navigation, at, row.file, row.line);
  };
}

async function reviewAsked(dialogs: Dialogs, defaults: { change: string; baseBranch: string }): Promise<Asked | null> {
  const change = await dialogs.prompt({ title: 'Review the change with an agent', label: 'The change', verb: 'set', initial: defaults.change });
  if (change === null) return null;
  const baseBranch = await dialogs.prompt({ title: 'Review the change with an agent', label: 'Base branch (empty: main or master)', verb: 'set', initial: defaults.baseBranch });
  return baseBranch === null ? null : { kind: 'review', change, baseBranch };
}

async function exploreAsked(dialogs: Dialogs): Promise<Asked | null> {
  const question = await dialogs.prompt({ title: 'Ask an agent about the code', label: 'Your question, such as: How does a request reach the database?', verb: 'ask', multiline: true });
  return question === null ? null : { kind: 'explore', question };
}

/** The CLI picked, and the folder the project's sessions start in; null when the pick is left. */
async function launchOn(link: Link, dialogs: Dialogs, projectId: string): Promise<Launch | null> {
  const clis = (await link.request('get-harnesses')).filter((h) => h.enabled);
  const offered = clis.length ? clis : [{ id: 'claude', label: 'Claude' }];
  const runtime = await dialogs.pick({ title: 'Start session with', choices: offered.map((cli) => ({ id: cli.id, title: cli.label })) });
  if (runtime === null) return null;
  const project = (await link.request('get-project-tree', false)).projects.find((p) => p.id === projectId);
  if (!project) throw new Error('This project is not there any more');
  return { projectId, projectPath: project.defaultCwd || project.root, runtime };
}

/** Opens a folder's ignore rules (.cbmignore) in the editor, made empty first when it has none. */
export function useIgnoreRules(projectId: string): (folder: string) => Promise<void> {
  const { link, navigation } = useShell();
  return async (folder) => openInFiles(navigation, { projectId, folder }, await ensureIgnoreFile(link, folder));
}

export type AskDefaults = { change: string; baseBranch: string };

/** "Ask an agent…": without `review` it asks a question about the code, with it for a review of a change. */
export function useAskAgent(projectId: string, folder: string): (review?: AskDefaults) => void {
  const { link, dialogs, navigation } = useShell();
  const run = useRun();
  return (review) =>
    run(async () => {
      const asked = await (review ? reviewAsked(dialogs, review) : exploreAsked(dialogs));
      const launch = asked && (await launchOn(link, dialogs, projectId));
      if (!asked || !launch) return;
      const sessionId = await askAgent(link, folder, asked, launch);
      dialogs.notice('Session started');
      navigation.open('terminal.live', { sessionId, projectId });
    });
}
