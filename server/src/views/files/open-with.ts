// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Open With" on a computer with no applications: the file in a program that runs in a terminal of Axiboard, the one of
// VISUAL or EDITOR, or one the user names. It is typed at the prompt of a new terminal after the user's yes.
import { shellQuote } from '@axiboard/shared/attachment-paste';
import { isList } from '@axiboard/shared/is-record';
import type { Choice } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { preference } from '../../ui/preferences';
import { sendInto, typedLine } from '../../ui/session-input';
import { openRepoTerminal } from '../git/repo-terminal';
import type { TerminalDeps } from './tree-reach';

const isText = (value: unknown): value is string => typeof value === 'string';

const RECENT = preference<readonly string[]>('files.openWithRecent', [], (stored) => (isList(stored) ? stored.filter(isText) : undefined));
const MOST_RECENT = 5;

const CONTROL = /\p{Cc}/u;

interface OpenedWith {
  readonly path: string;
  /** Where the terminal starts. */
  readonly folder: string;
  readonly projectId: string;
  /** Whether the editor of the terminal can show it. */
  readonly viewable: boolean;
}

/** The editor of Axiboard, the programs of the computer's variables, those used last, and another. */
export function openWithChoices({ preferences }: Pick<TerminalDeps, 'preferences'>, viewable: boolean, env: NodeJS.ProcessEnv = process.env): Choice[] {
  const named = (['VISUAL', 'EDITOR'] as const).flatMap((variable) => {
    const program = env[variable]?.trim();
    return program ? [{ program, variable }] : [];
  });
  const programs = new Map<string, string>(named.map(({ program, variable }) => [program, `the program of ${variable}`]));
  for (const program of preferences.get(RECENT)) {
    if (!programs.has(program)) programs.set(program, 'used before');
  }
  return [{ id: 'editor', title: 'Axiboard Editor', ...(viewable ? {} : { detail: 'no preview', disabled: true }) }, ...[...programs].map(([program, detail]) => ({ id: `run:${program}`, title: plainText(program), detail })), { id: 'other', title: 'Other Application…', detail: 'a program that runs in a terminal' }];
}

/** Runs `program` on the file in a new terminal, after a yes. */
async function runOn(deps: TerminalDeps, { path, folder, projectId }: OpenedWith, program: string): Promise<void> {
  const { link, dialogs, preferences } = deps;
  if (CONTROL.test(`${program}${path}`)) {
    dialogs.notice('A name with control characters cannot be typed into a terminal.', 'error');
    return;
  }
  const command = `${program} ${shellQuote(path)}`;
  const name = plainText(String(path.split('/').pop()));
  const text = `Runs this in a new terminal of Axiboard, in ${plainText(folder)}:\n\n${plainText(command)}`;
  if (!(await dialogs.confirm({ title: `Open ${name} with ${plainText(program)}?`, text, yes: 'Run', allows: true }))) return;
  preferences.set(RECENT, [program, ...preferences.get(RECENT).filter((one) => one !== program)].slice(0, MOST_RECENT));
  const sessionId = await openRepoTerminal(deps, { id: projectId, folder });
  await sendInto({ link, dialogs }, { current: sessionId, cli: 'the terminal' }, typedLine(command));
}

export async function openWith(deps: TerminalDeps, file: OpenedWith, editor: () => void): Promise<void> {
  const title = `Open ${plainText(String(file.path.split('/').pop()))} with`;
  const picked = await deps.dialogs.pick({ title, choices: openWithChoices(deps, file.viewable) });
  if (picked === null) return;
  if (picked === 'editor') {
    editor();
    return;
  }
  const program = picked === 'other' ? (await deps.dialogs.prompt({ title, label: 'A program that runs in a terminal, such as vim or less', verb: 'open' }))?.trim() : picked.slice('run:'.length);
  if (program) await runOn(deps, file, program);
}
