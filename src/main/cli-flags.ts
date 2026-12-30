// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The flags the app answers in a terminal without opening a window: -h/--help
// and -v/--version. app/entry.ts asks this before anything else, so it touches no
// database, log or single-instance lock, and answers while the app is running
// too.
//
// Only whole arguments count. Any other argument starts the app, Chromium's and
// Electron's switches included (`--v=1` is Chromium's verbose logging).

import fs from 'fs';
import path from 'path';
import { present } from '../common/present';

const HELP_FLAGS: string[] = ['-h', '--help'];
const VERSION_FLAGS: string[] = ['-v', '--version'];

/** The part of Electron's app these functions use. */
interface CliApp {
  getName(): string;
  getVersion(): string;
  exit(code?: number): void;
}

function helpText(program: string, name: string, version: string): string {
  return `${name} ${version}

Usage: ${program} [options]

With no options, opens the app.

Options:
  -h, --help     Print this help and exit
  -v, --version  Print the version and exit
`;
}

/** The text `argv` asks for, or null when it asks for none. Help wins over version. */
function flagAnswer(argv: string[], app: Pick<CliApp, 'getName' | 'getVersion'>): string | null {
  const args = argv.slice(1);
  const asks = (flags: string[]): boolean => args.some((arg) => flags.includes(arg));
  if (asks(HELP_FLAGS)) return helpText(path.basename(present(argv[0], 'program name')), app.getName(), app.getVersion());
  if (asks(VERSION_FLAGS)) return `${app.getVersion()}\n`;
  return null;
}

/**
 * When `argv` holds one of the flags, write the answer to stdout and exit.
 * Synchronous, so it is out before the process ends, also when stdout is a pipe.
 */
function answerCliFlags(argv: string[], app: CliApp, write: (text: string) => unknown = (text) => fs.writeSync(1, text)): boolean {
  const answer = flagAnswer(argv, app);
  if (answer === null) return false;
  write(answer);
  app.exit(0);
  return true;
}

export { flagAnswer, answerCliFlags };
export type { CliApp };
