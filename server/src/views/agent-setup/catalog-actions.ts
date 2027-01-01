// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a pick on a command does: copy it, or type it in the session, after asking when it must.
import { applyToDraft, type CommandDoc } from '@axiboard/shared/command-catalog-model';
import { guarded, openTerminal, type Tools } from '../installers/actions';
import type { Wait } from '../installers/data';
import type { SessionRow } from '../installers/session';
import { insertCommand, runEntry } from './catalog';
import { NO_ACTIONS, commandQuestion, type CommandAction } from './catalog-model';
import type { IntoChat } from './from-chat';

type CommandTools = Pick<Tools, 'link' | 'dialogs' | 'navigation'>;

export interface CommandJob {
  readonly entry: CommandDoc;
  readonly session: SessionRow;
  readonly copy: (text: string) => unknown;
  /** The message box Insert goes to, when the commands were opened from the session's Chat. */
  readonly chat?: IntoChat | null;
  readonly wait?: Wait;
}

/** Why the session takes nothing now, or null. */
function refusalOf(action: CommandAction, { isRunning }: SessionRow): string | null {
  if (!isRunning) return 'The session is not running.';
  return action.disabled ?? null;
}

async function typeIn({ link, dialogs, navigation }: CommandTools, action: CommandAction, { entry, session, wait }: CommandJob): Promise<void> {
  const why = refusalOf(action, session);
  if (why !== null) {
    dialogs.notice(why, 'error');
    return;
  }
  const question = commandQuestion(entry, action.id);
  if (question && !(await dialogs.confirm(question))) return;
  const typist = { link, dialogs };
  const into = { current: session.sessionId, cli: session.label };
  // A session that asks something holds the command: the reason is said, and the page stays.
  const typed = action.id === 'run' ? await runEntry(typist, into, action.text, wait) : await insertCommand(typist, into, action.text);
  if (typed) openTerminal(navigation, session);
}

/** `action` is undefined for an entry that is only read, such as a shortcut. */
export function takeAction(tools: CommandTools, action: CommandAction | undefined, job: CommandJob): void {
  if (!action) {
    tools.dialogs.notice(NO_ACTIONS);
    return;
  }
  if (action.id === 'copy') {
    job.copy(action.text.trimEnd());
    return;
  }
  if (action.id === 'insert' && job.chat) {
    job.chat((draft) => applyToDraft(draft, action.text));
    return;
  }
  guarded(tools.dialogs, 'Could not run it', () => typeIn(tools, action, job));
}
