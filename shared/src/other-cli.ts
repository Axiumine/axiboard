// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A CLI that Axiboard does not know, which the user gave a name and a command in Settings › CLIs › Other CLIs. Its
// sessions are terminals that say which CLI they run: Axiboard starts it, and reads nothing else of it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** The other CLI a terminal runs: never its command, which stays with the settings of the computer. */
interface OtherCli {
  id: string;
  name: string;
}

/** What tells a terminal from the rest: `isPlainTerminal` of a live session in the main process, `type` of a row. */
interface TerminalKind {
  isPlainTerminal?: boolean | undefined;
  type?: string | null | undefined;
  otherCli?: unknown;
}

/** Is it the user's own shell? Not when its terminal runs another CLI, which draws its screen as the known CLIs do. */
function isShell({ isPlainTerminal, type, otherCli }: TerminalKind): boolean {
  return (isPlainTerminal === true || type === 'terminal') && !otherCli;
}

export { isShell };
export type { OtherCli };
