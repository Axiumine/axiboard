// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The restart into a new version, in the window that has the engine: what it holds unsaved is asked about, the engine
// puts the version in place and, once the screen is given back, this process becomes it, in the same terminal. The
// sessions herdr-core keeps go on; a second window closes; paired devices reconnect to the new one.
import type { Restart, RestartAsk } from '../link/link';
import type { AppHosts } from './app-types';
import { messageOf } from './hooks';
import { plainText } from './plain-text';
import { unsavedOf } from './unsaved';

/** The questions of a restart that was asked for, by what stands in its way; none for one that may go on. */
function questionsOf({ version, unchecked }: RestartAsk, lost: readonly string[]) {
  const asked = (title: string, text: string, yes: string) => ({ title, text, yes, danger: true, allows: true });
  const questions = lost.length > 0 ? [asked(`Restart into Axiboard Server ${version}?`, `Not saved: ${lost.join(', ')}. It is lost if you restart.`, 'Restart')] : [];
  // It may carry the words of gh, another program.
  if (unchecked !== undefined) questions.push(asked(`Install ${version} without the provenance check?`, plainText(unchecked), 'Install'));
  return questions;
}

/** The new version, in place; null when the person says no to a question, or when it could not be put there. */
export async function askedToRestart(ask: RestartAsk, { dialogs, unsaved }: AppHosts): Promise<Restart | null> {
  for (const question of questionsOf(ask, unsavedOf(unsaved))) {
    if (await dialogs.dialogs.confirm(question)) continue;
    ask.stay();
    return null;
  }
  return ask.install();
}

/** What of the process becomes the new program. */
export interface Replaceable {
  readonly argv: readonly string[];
  /** Node's process.execve: it does not return when it works. */
  readonly execve?: ((file: string, args: readonly string[], env: NodeJS.ProcessEnv) => unknown) | undefined;
  readonly stdout: { write: (text: string) => unknown };
  readonly stderr: { write: (text: string) => unknown };
}

/** Starts the new version in the place of this one, with the same arguments. Answers the exit code when it could not. */
export function becomeNew(proc: Replaceable, env: NodeJS.ProcessEnv, { version, launcher, goBack }: Restart): number {
  // It stays in the terminal, above the new program: what to run if that one does not start.
  proc.stdout.write(`Restarting into Axiboard Server ${version}. If it does not start, this goes back: ${goBack}\n`);
  try {
    proc.execve?.(launcher, [launcher, ...proc.argv.slice(2)], env);
  } catch (error) {
    proc.stderr.write(`It could not be started: ${messageOf(error)}\n`);
  }
  proc.stderr.write('Start axiboard-server again to run the new version.\n');
  return 1;
}
