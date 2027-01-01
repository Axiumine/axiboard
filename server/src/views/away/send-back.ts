// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Send back to <agent>": a pull request whose checks failed goes back to the session that wrote the code, with the
// checks that failed and what was written on it. It is offered in the menu of the session and of the pull request, and
// says what the session gets before the yes. The push stays the user's.
import { AWAY_WORDS, failedPullRequest } from '@axiboard/shared/agents-away-unattended';
import { isList } from '@axiboard/shared/is-record';
import type { Session } from '@axiboard/shared/remote/dto';
import type { PullRequest } from '@axiboard/shared/remote/dto-review';
import type { SessionPullRequest } from '@axiboard/shared/session-next-step';
import { sessionTitle } from '@axiboard/shared/session-rows';
import type { Link } from '../../link/link';
import { accepted, attempt } from '../../ui/attempt';
import type { Dialogs } from '../../ui/contract';
import { line } from './model';

interface Asking {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

interface Sent {
  readonly session: Session;
  readonly agent: string;
  readonly number: number;
  readonly url: string;
}

/** What the session is told (src/main/agents/unattended.ts), and what the file it names holds. */
const words = (number: number, permissions: string): string =>
  [
    'The session gets this line, typed when it waits for input; one that is stopped is resumed with it:',
    '',
    `“axiboard: the checks of pull request #${number} failed. Read the file … and fix them; do not push.”`,
    '',
    `The file holds the names of the failed checks and the comments of #${number}, read from GitHub at your yes, as text written by others, with its secrets masked. The push stays yours.`,
    '',
    permissions,
  ].join('\n');

const KEPT = 'It runs: it keeps the permissions it was started with.';
// As src/main/agents/agent-launch.ts resumes a session of an agent: what was kept at its start goes over the folder's.
const RESUMED = 'It is stopped, and is resumed with the folder’s permissions, and over them those kept from its start.';

/** What is known of what it may do without asking, which depends on whether it runs now. */
async function permissionsOf(link: Link, sessionId: string): Promise<string> {
  const active = await link.request('get-active-sessions').catch(() => null);
  if (!isList(active)) return `${KEPT}\n${RESUMED}`;
  return active.includes(sessionId) ? KEPT : RESUMED;
}

/** The sessions being sent to: reading the checks takes seconds, and a second yes must not send them twice. */
const sending = new Set<string>();

async function sendBack({ link, dialogs }: Asking, { session, agent, number, url }: Sent): Promise<void> {
  const { sessionId } = session;
  if (sending.has(sessionId)) {
    dialogs.notice('This session is being sent to already.');
    return;
  }
  // Held from the question on: two presses must not both get past it.
  sending.add(sessionId);
  const text = `${line(sessionTitle(session))}\n\n${words(number, await permissionsOf(link, sessionId))}`;
  if (await dialogs.confirm({ title: `Send back to ${line(agent)}?`, text, yes: 'Send back', allows: true })) {
    await attempt(dialogs, async () => {
      accepted(await link.request('send-back-pull-request', sessionId, url));
      dialogs.notice(AWAY_WORDS.sent);
    });
  }
  sending.delete(sessionId);
}

/** The entry of a session's menu, while a pull request of it has failed checks and an agent wrote it. */
export function sendBackItems(asking: Asking, session: Session, pulls: readonly SessionPullRequest[]): { id: string; title: string; detail: string; run: () => Promise<void> }[] {
  const failed = failedPullRequest(pulls);
  const { agentName } = session;
  if (!failed || !agentName || !asking.link.has('send-back-pull-request')) return [];
  const { number, url } = failed;
  return [{ id: 'send-back', title: `Send back to ${line(agentName)}`, detail: `the failed checks of #${number}`, run: () => sendBack(asking, { session, agent: agentName, number, url }) }];
}

const FAILED: ReadonlySet<string | null> = new Set(['FAILURE', 'ERROR']);

/** The sessions of an agent that are linked to this pull request. */
async function authorsOf(link: Link, url: string): Promise<Session[]> {
  const [linked, folders] = await Promise.all([link.request('get-session-pull-requests'), link.request('get-projects', true)]);
  const bySession: Partial<Record<string, SessionPullRequest[]>> = linked.bySession ?? {};
  return folders.flatMap((folder) => folder.sessions).filter((session) => !!session.agentName && !!bySession[session.sessionId]?.some((pull) => pull.url === url));
}

/** The entries of a pull request's menu: one for each session of an agent that worked on it. None while its checks pass. */
export async function sendBackEntries(asking: Asking, { number, url, checks }: Pick<PullRequest, 'number' | 'url' | 'checks'>): Promise<{ title: string; detail: string; run: () => Promise<void> }[]> {
  if (!FAILED.has(checks) || !asking.link.has('send-back-pull-request') || !asking.link.has('get-session-pull-requests')) return [];
  // What cannot be read leaves the menu as it was.
  const authors = await authorsOf(asking.link, url).catch(() => []);
  return authors.map((session) => {
    const agent = String(session.agentName);
    return { title: `Send back to ${line(agent)}…`, detail: line(sessionTitle(session)), run: () => sendBack(asking, { session, agent, number, url }) };
  });
}
