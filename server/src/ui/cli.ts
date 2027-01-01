// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command line of axiboard-server: what it was asked, and whether this terminal can show it.

export const USAGE = `Usage: axiboard-server [--attach | --help | --version]

Axiboard in a terminal, on a computer with no graphical interface: its projects,
its coding-agent sessions and everything the phone app does.

It needs an interactive terminal. To keep it on after you leave, run it in tmux.
For a second window on the one that runs, as over a second SSH login, start it
with --attach: once you say yes to it in the first one, it shows the same
sessions, and it closes when the first one ends.
Sessions kept by herdr-core go on when it stops; schedules, notifications and
phone access do not.

In the program, a prefix key leads to the shell: ctrl+], until you choose
another. Then space opens the palette, and q quits.

  --attach       a second window on the Axiboard Server that runs
  -h, --help     shows this text
  -v, --version  shows the version
`;

export type Asked = { readonly kind: 'run' | 'attach' | 'help' | 'version' } | { readonly kind: 'wrong'; readonly argument: string };

/** What each argument asks, when it is the only one. */
const FLAGS: ReadonlyMap<string, 'attach' | 'help' | 'version'> = new Map([
  ['--attach', 'attach'],
  ['-h', 'help'],
  ['--help', 'help'],
  ['-v', 'version'],
  ['--version', 'version'],
]);

export function parseArgs(args: readonly string[]): Asked {
  const [first, ...rest] = args;
  if (first === undefined) return { kind: 'run' };
  const kind = rest.length ? undefined : FLAGS.get(first);
  return kind ? { kind } : { kind: 'wrong', argument: [first, ...rest].find((one) => !FLAGS.has(one)) ?? first };
}

/** Why a second window is not opened from inside a session of Axiboard's. */
export const INSIDE_SESSION = "This terminal is inside one of Axiboard's sessions, which gets no second window. Start it in a terminal of your own, as over a second SSH login.";

/** What the second window says while the person has not answered in the first. */
export const sayYes = (code: string): string => `Say yes in the first window: it asks there about the code ${code}.\nIf nobody is looking at it, go to it first (in tmux: tmux attach). It waits one minute.\n`;

export interface TerminalFacts {
  readonly term: string | undefined;
  readonly input: boolean | undefined;
  readonly output: boolean | undefined;
}

/** Why the interface cannot be drawn here, or null. */
export function terminalProblem({ term, input, output }: TerminalFacts): string | null {
  if (!input || !output) return 'axiboard-server needs an interactive terminal: its input or output is not one. Over SSH, use "ssh -t"; in Docker, "docker run -it".';
  if (!term || term === 'dumb') return `axiboard-server cannot draw on this terminal (TERM is ${term ? '"dumb"' : 'not set'}). Set TERM to what your terminal is, such as xterm-256color.`;
  return null;
}
