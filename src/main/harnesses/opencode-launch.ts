// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How an OpenCode session is launched (opencode.ts).
//
// `opencode --session <id>` opens that session, or creates it under exactly
// that id when it does not exist yet: see opencode.ts.

import type { LaunchArgsInput, PendingLaunch } from './types';

const asText = (value: unknown): string => String(value);

/** Only a new session has to wait for its row; a resume already has its id. */
export function needsIdDetection({ isNew }: PendingLaunch): boolean {
  return !!isNew;
}

/** The row is ours when it carries the id the launch chose (its tag). */
export function matchesLaunch(signals: { sessionId?: string } | null | undefined, pending: PendingLaunch | null | undefined): boolean {
  return !!signals?.sessionId && signals.sessionId === pending?.tag;
}

// The root command has no --fork; forking goes through OpenCode's background
// service, which Axiboard does not talk to yet.
export const canFork = false;

/**
 * Argv for the opencode binary. The project directory is the PTY's cwd, so it
 * is not repeated. Claude's and Codex's options (permission modes, extra
 * directories, model) have no OpenCode flag at the root and are ignored.
 * OpenCode's own model and effort have no flag either: the app sets them through its service first (opencode-tools.js).
 */
export function buildLaunchArgs({ sessionId, options }: LaunchArgsInput): string[] {
  const args = ['--session', asText(sessionId)];
  const prompt = options?.initialPrompt ? asText(options.initialPrompt) : ''; // one that starts with "-" is read as a flag unless joined
  if (prompt) args.push(...(prompt.startsWith('-') ? [`--prompt=${prompt}`] : ['--prompt', prompt]));
  if (options?.dangerouslySkipPermissions) args.push('--auto');
  return args;
}
