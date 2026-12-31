// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session of a fixer: its folder, the options of that repository, and the rejection as its first prompt.

import { resolveOptions } from '../../../shared/src/session-config';
import { qualityHooks } from '../agents/quality/hooks';
import { carryAnswers, startingPrompt } from '../session-control-worktree';
import type { CreateWorktree } from '../session-control-worktree';
import type { WorktreeSetup } from '../worktree-setup';
import { QueueError } from './engine';
import type { FailureCard } from './engine';
import { fixPlace } from './fix-place';
import type { PlaceAsked } from './fix-place';
import { fixerPrompt } from './outcome-text';
import type { RunGit } from './worktree-git';

export interface FixerApp {
  settingsFor: (folder: string) => { agentSessions?: unknown; agentSessionsMaxRunning?: number };
  createWorktree: CreateWorktree;
  /** Claude Code's answers for a folder, given to another (claude-trust.ts). */
  carryAnswers: (from: string, to: string) => Promise<unknown>;
  launcher: {
    launch(request: Record<string, unknown>, extra: { launch?: Link; setup?: WorktreeSetup }): Promise<{ error?: string; sessionId?: string }>;
  };
}

interface Link {
  launchedBy: string;
  squadId: string;
  squadName: string;
}

export interface FixerAsked extends PlaceAsked {
  launch: Link;
  card: FailureCard | null;
}

export interface LaunchFixerDeps {
  app: FixerApp;
  git: RunGit;
  warn: (message: string) => void;
}

/** The new session's id. */
export async function launchFixer({ app, git, warn }: LaunchFixerDeps, asked: FixerAsked): Promise<string> {
  const { projectId, repository, entry, cli, launch, card } = asked;
  const place = await fixPlace({ git, createWorktree: app.createWorktree }, asked);
  if (cli === 'claude' && place.made) {
    await carryAnswers(app.carryAnswers, repository, place.path, { error: (...said) => warn(said.map(String).join(' ')) });
  }
  const options: Record<string, unknown> = resolveOptions(cli, app.settingsFor(repository), {});
  // Claude's own Worktree option would make a second worktree inside this one.
  if (cli === 'claude') options.worktree = false;
  // Which agent the user made the fixer of this project, so that it remembers the usual causes.
  const agent = qualityHooks.projectAgent(projectId, 'fixer');
  if (agent) Object.assign(options, { agentProfileId: agent.id, agentHow: 'started' });
  const { setup } = place;
  const launched = await app.launcher.launch(
    {
      mode: 'new',
      projectPath: place.path,
      projectId,
      runtime: cli,
      options,
      initialPrompt: startingPrompt(fixerPrompt(entry, card, place.made), setup),
    },
    { launch, ...(setup && { setup }) },
  );
  if (launched.error) throw new QueueError('failed', launched.error);
  return String(launched.sessionId);
}
