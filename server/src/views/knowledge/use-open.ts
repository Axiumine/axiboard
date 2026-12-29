// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Going to a symbol's page, and asking an agent about a folder's graph.
import { useCallback } from 'react';
import type { Dialogs } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import type { Link } from '../../link/link';
import { askAgent } from './actions';
import type { Asked, Launch } from './actions';
import { useRun } from './use-actions';

export function useOpenSymbol(projectId: string, folder: string): (qn: string) => void {
  const { navigation } = useShell();
  return useCallback((qn) => navigation.open('knowledge.symbol', { projectId, folder, focusOn: { name: qn } }), [navigation, projectId, folder]);
}

async function reviewAsked(dialogs: Dialogs, defaults: { change: string; baseBranch: string }): Promise<Asked | null> {
  const change = await dialogs.prompt({ title: 'Review the change with an agent', label: 'The change', initial: defaults.change });
  if (change === null) return null;
  const baseBranch = await dialogs.prompt({ title: 'Review the change with an agent', label: 'Base branch (empty: main or master)', initial: defaults.baseBranch });
  return baseBranch === null ? null : { kind: 'review', change, baseBranch };
}

async function exploreAsked(dialogs: Dialogs): Promise<Asked | null> {
  const question = await dialogs.prompt({ title: 'Ask an agent about the code', label: 'How does a request reach the database?', multiline: true });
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
