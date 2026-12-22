// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first prompt of a session that continues another one: the part the main
// process writes (main/handoff/prompt.ts), then the instructions of the window,
// which the user may change.

export const DEFAULT_INSTRUCTIONS = 'Before you change anything, find out the goal, what is done and what is left, and check the real state with git status, git diff and git log. Then say in a few lines where the work stands and what you will do next, and go on.';

/**
 * One line, with no double quote: the prompt is an argument of the CLI's command line, where cmd.exe ends the
 * line at a new one and Windows PowerShell mangles quotes (shell-profiles.ts). The part written first is what the
 * CLI reads first, so instructions that start with "-" or "/" are no option or command.
 */
export function composeContinuationPrompt(head: string, instructions: string): string {
  return `${head} ${instructions}`.replace(/\s+/g, ' ').replaceAll('"', "'").trim();
}
