// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a pick on a command does: copy it, or type it in the session, after asking when it must.
import type { CommandDoc } from '@axiboard/shared/command-catalog-model';
import { guarded, openTerminal, type Tools } from '../installers/actions';
import type { Wait } from '../installers/data';
import type { SessionRow } from '../installers/session';
import { insertCommand, runEntry } from './catalog';
import { NO_ACTIONS, commandQuestion, type CommandAction } from './catalog-model';

export interface CommandJob {
  readonly entry: CommandDoc;
  readonly session: SessionRow;
  readonly copy: (text: string) => unknown;
  readonly wait?: Wait;
}

/** Why the session takes nothing now, or null. */
function refusalOf(action: CommandAction, { isRunning }: SessionRow): string | null {
  if (!isRunning) return 'The session is not running.';
  return action.disabled ?? null;
}

async function typeIn({ link, dialogs, navigation }: Tools, action: CommandAction, { entry, session, wait }: CommandJob): Promise<void> {
  const why = refusalOf(action, session);
  if (why !== null) {
    dialogs.notice(why, 'error');
    return;
  }
  const question = commandQuestion(entry, action.id, session.state);
  if (question && !(await dialogs.confirm(question))) return;
  if (action.id === 'run') await runEntry(link, session.sessionId, action.text, wait);
  else await insertCommand(link, session.sessionId, action.text);
  openTerminal(navigation, session);
}

/** `action` is undefined for an entry that is only read, such as a shortcut. */
export function takeAction(tools: Tools, action: CommandAction | undefined, job: CommandJob): void {
  if (!action) {
    tools.dialogs.notice(NO_ACTIONS);
    return;
  }
  if (action.id === 'copy') {
    job.copy(action.text.trimEnd());
    return;
  }
  guarded(tools.dialogs, 'Could not run it', () => typeIn(tools, action, job));
}
