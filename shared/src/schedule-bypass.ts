// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A scheduled task that starts by itself from a text others can write (a ticket, a pull request), in a mode that runs
// everything without asking: nothing would check what that text makes the session do, so it waits for the user's yes.
import type { ScheduleCondition } from './remote/dto';

/** What of a condition others can write, as a yes is for it alone; null when they write none of it. */
function writtenByOthers(condition: Pick<ScheduleCondition, 'pulls' | 'command'> | null | undefined): string | null {
  const pulls = !!condition?.pulls;
  const command = condition?.command?.trim() || null;
  return pulls || command ? JSON.stringify([pulls, command]) : null;
}

/** The same in Custom Arguments: of Claude Code, of Codex (--yolo is its short form) and of OpenCode. */
const ASKS_NOTHING = /--dangerously-skip-permissions|bypassPermissions|--dangerously-bypass-approvals-and-sandbox|danger-full-access|(?:^|\s)--(?:yolo|auto)(?:\s|$)/;

/**
 * Whether a session of a CLI with these options runs everything without asking. Codex with no sandbox does, whatever
 * its approval says: it asks to leave the sandbox, and there is none. OpenCode does with any: its own rules allow all
 * but reading `.env` files (opencode.ai/docs/permissions, Defaults), and only a read-only session of ours has others.
 */
function asksNothing(cli: string, { permissionMode, dangerouslySkipPermissions, codexSandbox, customArgs, agentReadOnly }: Readonly<Record<string, unknown>>): boolean {
  if (cli === 'opencode') return agentReadOnly !== true;
  if (dangerouslySkipPermissions === true || permissionMode === 'bypassPermissions' || codexSandbox === 'danger-full-access') return true;
  return typeof customArgs === 'string' && ASKS_NOTHING.test(customArgs);
}

/** Why such a task did not start, in its skipped starts. */
const WAITS_FOR_YES = 'Waits for your yes: it would run everything without asking for permission (Bypass), and others can write what it starts from. Allow it in the task, on the computer, or choose a mode that asks, if its CLI has one.';

/** What the task says where the yes is asked for, and the words of that yes. */
const BYPASS_WHY = 'This task runs everything without asking for permission (Bypass), and others can write what it starts from: a ticket, a pull request. It does not start by itself until you allow it here. Run now always works.';
const BYPASS_ALLOW = 'Let it start by itself in Bypass';

export { writtenByOthers, asksNothing, WAITS_FOR_YES, BYPASS_WHY, BYPASS_ALLOW };
