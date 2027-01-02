// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What start_session does around the folder of a new session (session-starts.ts): the worktree it asks for, the post-create
// command to run there, Claude Code's answers for the folder, and the prompt.

import type { WorktreeSetup } from './worktree-setup';

const NO_REPOSITORY = 'A worktree needs a project folder that is a git repository.';

/** What createWorktree (worktrees.ts) answers, as far as it is read here: a refusal, or what was made. */
export interface CreatedWorktree {
  error?: string;
  worktree: { path: string; branch: string; mainPath: string };
  postCreateCmd?: string;
  postCreateForAgents?: boolean;
  /** What went wrong though the worktree is there, as a post-checkout hook that failed. */
  warnings?: string[];
}

export type CreateWorktree = (projectId: string, spec: Record<string, unknown>) => Promise<CreatedWorktree>;

/** The worktree of a new session: its folder, the command to run there first, and what to tell the agent about that command. */
export interface NewWorktree {
  path: string;
  setup?: WorktreeSetup;
  note?: string;
  warnings?: string[];
}

const placed = (path: string, warnings: string[] | undefined): NewWorktree => (warnings?.length ? { path, warnings } : { path });

/** What the answer of start_session says of the folder it made. */
export const saidOfPlace = ({ note, warnings }: NewWorktree): { postCreate?: string; warnings?: string[] } => ({
  ...(note && { postCreate: note }),
  ...(warnings && { warnings }),
});

export interface WorktreeAsked {
  folder: string | null;
  branch: string;
  cli: string;
  /** Where the new branch starts; left out, the Worktrees code chooses. */
  startPoint?: string;
  platform?: string;
}

/**
 * A new worktree of the repository in `folder`, on a new branch, attached to
 * the project as the Worktrees tab attaches one (design 11). The project's
 * post-create command goes with it only where its settings say so for agents.
 */
export async function newWorktree(createWorktree: CreateWorktree, project: { id: string } | null | undefined, asked: WorktreeAsked, refuse: (message: string) => never): Promise<NewWorktree> {
  if (!project) refuse(NO_REPOSITORY);
  let made: CreatedWorktree;
  try {
    made = await createWorktree(project.id, {
      repoPath: asked.folder,
      mode: 'new',
      branch: asked.branch,
      attach: true,
      ...(asked.startPoint && { startPoint: asked.startPoint }),
    });
  } catch {
    refuse(NO_REPOSITORY); // worktrees.js: not a repository of the project
  }
  if (made.error) refuse(made.error);
  const { path, branch, mainPath } = made.worktree;
  const command = made.postCreateForAgents ? made.postCreateCmd : '';
  const at = placed(path, made.warnings);
  if (!command) return at;
  if ((asked.platform ?? process.platform) === 'win32') return { ...at, note: 'not run on Windows' };
  // OpenCode's launch script is waited for a limited time (opencode-launch.ts), and a command may take longer.
  if (asked.cli === 'opencode') return { ...at, note: 'not run for OpenCode sessions' };
  return { ...at, setup: { command, mainPath, worktreePath: path, branch } };
}

/** Gives the new folder what Claude Code keeps for the caller's (claude-trust.ts). It never stops the start. */
export async function carryAnswers(carry: (from: string, to: string) => Promise<unknown>, from: string, to: string, log: { error(...args: unknown[]): void }): Promise<void> {
  try {
    await carry(from, to);
  } catch (err) {
    log.error("[session-control] could not give a new session its caller's answers", err);
  }
}

/**
 * The prompt as the launcher gets it: a fixed line, then the agent's text
 * untouched. The real CLIs run some first words, options and slash commands
 * (Claude runs "/plan" even after a space or a new line) instead of sending
 * them as text, and a list of those would go out of date. With this line the
 * first thing a CLI reads is the same for every prompt. A session that has a
 * post-create command in front of it is also told where to see how it ended.
 */
export function startingPrompt(prompt: string, setup?: WorktreeSetup): string {
  const after = setup ? "\n\nIf AXIBOARD_POST_CREATE_EXIT is set, the project's post-create command ran in this folder before you started, and that is its exit status." : '';
  return `Task:\n${prompt}${after}`;
}
