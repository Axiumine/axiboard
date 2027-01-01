// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What goes into a session's prompt from the agents, never sent: the answer of an agent back to the session it was asked
// from, the request to consult an agent, and the message about the tests that got weaker. The computer types it
// (src/main/agents/ask.ts, src/main/checks/ipc.ts) and refuses a session that works or waits; ui/session-input.ts holds
// it too, so that nothing is typed into a question.
import type { AgentAskOrigin } from '@axiboard/shared/remote/dto-agents-ask';
import type { Navigation } from '../../ui/contract';
import { attempt } from '../../ui/attempt';
import { typeInto, type Typist } from '../../ui/session-input';
import { ask } from './data';
import { mayStartSessions } from './model';

const SHORT = 28;

export const shortTitle = (title: string): string => (title.length > SHORT ? `${title.slice(0, SHORT - 1).trimEnd()}…` : title);

type Moving = Typist & { readonly navigation: Pick<Navigation, 'open'> };

/**
 * The last answer of `asked`, put in the prompt of the session it was asked from, whose terminal is then shown: what was
 * put there is read before anything is sent with it, also by who writes to that session in its chat.
 */
export async function insertAnswer({ link, dialogs, navigation }: Moving, asked: string, origin: AgentAskOrigin): Promise<void> {
  const typed = await typeInto({ link, dialogs }, { current: origin.sessionId }, () => ask(link, 'insert-agent-answer', asked, 'type'));
  if (!typed) return;
  dialogs.notice('Put in the other session, not sent');
  navigation.open('terminal.live', { sessionId: origin.sessionId });
}

export async function copyAnswer({ link, dialogs }: Typist, asked: string, copy: (text: string) => unknown): Promise<void> {
  await attempt(dialogs, async () => copy((await ask(link, 'insert-agent-answer', asked, 'copy')).text));
}

/** Asks which agent, puts the request in the session's prompt and shows its terminal, where the user ends the sentence. */
export async function consult({ link, dialogs, navigation }: Moving, sessionId: string): Promise<void> {
  await attempt(dialogs, async () => {
    const agents = (await ask(link, 'get-agent-profiles')).filter((agent) => mayStartSessions(agent) && agent.callable);
    const picked = await dialogs.pick({ title: 'Let this session ask…', choices: agents.map(({ id, name, role }) => ({ id, title: name, ...(role ? { detail: role } : {}) })) });
    if (picked === null) return;
    const typed = await typeInto({ link, dialogs }, { current: sessionId }, () => ask(link, 'insert-agent-request', sessionId, picked, 'type'));
    if (typed) navigation.open('terminal.live', { sessionId });
  });
}

/** The message about the weaker tests of `repository`, as a draft in the session's prompt; true when it is there. */
export async function draftFindings(typist: Typist, sessionId: string, repository: string): Promise<boolean> {
  return typeInto(typist, { current: sessionId }, () => ask(typist.link, 'draft-branch-findings', sessionId, 'type', repository));
}
