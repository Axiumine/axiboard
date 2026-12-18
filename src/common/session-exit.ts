// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

// Did the user end this session, or did it die on its own? An exit the user
// asked for tears the session down; anything else keeps the terminal mounted
// behind an exit banner so the error output stays readable. Main (the launch of
// a session that is over for good is let go, wire-session-pty.ts) and the window
// (terminal-manager.ts) tell them apart the same way.
//
// `userStopped` covers the UI stop button (main marks the kill as requested).
// A clean code-0 exit with no signal covers `/exit` and ctrl-D. Everything
// else — a non-zero code, or a signal we didn't send (SIGSEGV, an OOM kill) —
// is a death. The exit code alone can't decide this: node-pty reports a
// signal kill as code 0, so the stop button would look exactly like a crash.
export function wasIntentionalExit({ exitCode, signal, userStopped }: { exitCode?: number | null; signal?: unknown; userStopped?: boolean }): boolean {
  if (userStopped) return true;
  return exitCode === 0 && !signal;
}
