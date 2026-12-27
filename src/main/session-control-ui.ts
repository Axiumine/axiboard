// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Showing the user an interface (OpenUI Lang): ui_reference and show_ui (session-control.ts).

import { checkUiSource, uiGuide } from './genui-source';
import { refuse } from './session-control-messages';
import type { SessionControlDeps } from './session-control-deps';
import type { FollowedSession } from './session-control-live';
import type { SessionReads } from './session-control-read';

/** Why a source is not shown, for the agent. */
function notShown(problems: string[]): string {
  const count = problems.length === 1 ? 'one thing is' : `${problems.length} things are`;
  const them = problems.length === 1 ? 'it' : 'them';
  const list = problems.map((problem) => `- ${problem}`).join('\n');
  return `The interface was not shown: ${count} wrong with the source. Fix ${them} and call show_ui again.\n${list}`;
}

export function createUiTools(genUi: NonNullable<SessionControlDeps['genUi']>, reads: Pick<SessionReads, 'projectOfSession'>) {
  function uiReference(): string {
    return uiGuide();
  }

  /** The text of a call that gives the agent more than a value: the first line is the answer. */
  function showUi(caller: FollowedSession, { title: given, ui }: { title: string; ui: string }): string {
    // One line: the first line of the answer is the link and the title.
    const title = given.replace(/\s+/g, ' ').trim();
    if (!title) refuse('"title" must not be blank.');
    const problems = checkUiSource(ui);
    if (problems.length) refuse(notShown(problems));
    const { id } = genUi.save({ sessionId: caller.id, projectId: reads.projectOfSession(caller.id)?.id ?? null, title, source: ui });
    return `Shown to the user in Axiboard: axiboard-ui://${id} (${title})\nWhat the user does in it reaches you as a new message.`;
  }

  return { uiReference, showUi };
}
