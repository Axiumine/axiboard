// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command line of axiboard-server: what it was asked, and whether this terminal can show it.

export const USAGE = `Usage: axiboard-server [--help | --version]

Axiboard in a terminal, on a computer with no graphical interface: its projects,
its coding-agent sessions and everything the phone app does.

It needs an interactive terminal. To keep it on after you leave, run it in tmux.
Sessions kept by herdr-core go on when it stops; schedules, notifications and
phone access do not.

In the program, ctrl+] is the prefix key: ctrl+] then space opens the palette,
ctrl+] then q quits.

  -h, --help     shows this text
  -v, --version  shows the version
`;

export type Asked = { readonly kind: 'run' | 'help' | 'version' } | { readonly kind: 'wrong'; readonly argument: string };

const FLAGS: ReadonlySet<string> = new Set(['-h', '--help', '-v', '--version']);

export function parseArgs(args: readonly string[]): Asked {
  const [first, ...rest] = args;
  if (first === undefined) return { kind: 'run' };
  if (!rest.length && (first === '-h' || first === '--help')) return { kind: 'help' };
  if (!rest.length && (first === '-v' || first === '--version')) return { kind: 'version' };
  return { kind: 'wrong', argument: [first, ...rest].find((one) => !FLAGS.has(one)) ?? first };
}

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
