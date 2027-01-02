// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents add to the menu of a session: its agent's page, the request to consult one, a review of its work, what
// its branch changed, the other try of a two-agent one, and its answer back to the session it was asked from.
import type { Session } from '@axiboard/shared/remote/dto';
import type { AgentAskOrigin } from '@axiboard/shared/remote/dto-agents-ask';
import type { Link } from '../../link/link';
import type { Dialogs, Navigation } from '../../ui/contract';
import { useLoaded } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { consult, copyAnswer, insertAnswer, shortTitle } from './answer-back';
import { ask } from './data';
import { mayStartSessions } from './model';

/** What only the computer can say of a session before its menu is drawn. */
export interface AgentFacts {
  /** Where the answer of a session born from Ask goes back to. */
  readonly origin: AgentAskOrigin | null;
  /** It is one of a two-agent try. */
  readonly isTry: boolean;
  /** An agent other sessions can ask. */
  readonly consultants: boolean;
}

const NONE: AgentFacts = { origin: null, isTry: false, consultants: false };

type Of = Pick<Session, 'sessionId' | 'agentId' | 'type'>;

/** Where the answer of a session born from Ask goes back to; null for any other. */
export async function originOf(link: Link, { sessionId, agentId }: Pick<Of, 'sessionId' | 'agentId'>): Promise<AgentAskOrigin | null> {
  if (!agentId || !link.has('get-agent-ask-origin')) return null;
  const answer = await link.request('get-agent-ask-origin', sessionId).catch(() => null);
  return answer && 'title' in answer ? answer : null;
}

/** Whether the session is one of a two-agent try. */
export async function isTry(link: Link, { sessionId, agentId }: Pick<Of, 'sessionId' | 'agentId'>): Promise<boolean> {
  if (!agentId || !link.has('get-agent-duel')) return false;
  const answer = await link.request('get-agent-duel', sessionId).catch(() => null);
  return !!answer && !('error' in answer);
}

async function consultants(link: Link): Promise<boolean> {
  if (!link.has('get-agents')) return false;
  const rows = await ask(link, 'get-agent-profiles').catch(() => []);
  return rows.some((agent) => mayStartSessions(agent) && agent.callable);
}

/** What cannot be read leaves its entry out, and the rest of the menu there. */
export async function readAgentFacts(link: Link, session: Of): Promise<AgentFacts> {
  if (session.type === 'terminal') return NONE;
  const [origin, tried, callable] = await Promise.all([originOf(link, session), isTry(link, session), consultants(link)]);
  return { origin, isTry: tried, consultants: callable };
}

/** The same for the session in front, read again when the agents, and their links, change. */
export function useAgentFacts(session: Of | undefined): AgentFacts {
  const loaded = useLoaded(`agent-facts:${session?.sessionId ?? ''}:${session?.agentId ?? ''}`, async (link) => (session ? await readAgentFacts(link, session) : NONE), ['agent-profiles-changed']);
  return loaded.data ?? NONE;
}

export interface AgentMenuDeps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly copy?: ((text: string) => unknown) | undefined;
}

interface AgentItem {
  readonly id: string;
  readonly title: string;
  readonly detail?: string;
  readonly run: () => unknown;
}

/** "Insert in …", or "Copy answer" where the answer can only be copied, as the desktop's button. */
function answerItems(deps: AgentMenuDeps, sessionId: string, origin: AgentAskOrigin | null | undefined): AgentItem[] {
  const { copy } = deps;
  if (!origin) return [];
  const title = shortTitle(plainText(origin.title));
  if (origin.canInsert) return [{ id: 'insert-answer', title: `Insert in “${title}”`, detail: 'its last answer, not sent', run: () => insertAnswer(deps, sessionId, origin) }];
  return copy ? [{ id: 'copy-answer', title: 'Copy answer', detail: `asked from ${title}`, run: () => copyAnswer(deps, sessionId, copy) }] : [];
}

function pageItem({ link, navigation }: AgentMenuDeps, { agentId, agentName }: Session): AgentItem[] {
  if (!agentId || !link.has('get-agents')) return [];
  return [{ id: 'agent-page', title: 'Go to its agent', ...(agentName ? { detail: agentName } : {}), run: () => navigation.open('agents.page', { focusOn: { id: agentId } }) }];
}

/** The agent's mark on a card of the Session Overview: a press opens its page. */
export function agentMarks(navigation: Pick<Navigation, 'open'>, { agentId }: Pick<Session, 'agentId'>): { mark: string; run: () => void }[] {
  return agentId ? [{ mark: '◇', run: () => navigation.open('agents.page', { focusOn: { id: agentId } }) }] : [];
}

/** "Learn from this session…", as the desktop's menus; the agent of the session is picked at first. */
export function learnItems({ link, navigation }: AgentMenuDeps, { sessionId, agentId }: Pick<Session, 'sessionId' | 'agentId'>): AgentItem[] {
  if (!link.has('prepare-agent-learn')) return [];
  const focusOn: Record<string, string> = { mode: 'session', sessionId, ...(agentId ? { profileId: agentId } : {}) };
  return [{ id: 'learn', title: 'Learn from this session…', run: () => navigation.open('agents.learn', { focusOn }) }];
}

export function agentItems(deps: AgentMenuDeps, session: Session, facts: AgentFacts | undefined): AgentItem[] {
  if (session.type === 'terminal') return [];
  const { sessionId } = session;
  const { link, navigation } = deps;
  const page = (id: string): void => navigation.open(id, { sessionId });
  const { consultants: canConsult, isTry: tried, origin } = facts ?? NONE;
  return [
    ...pageItem(deps, session),
    ...(canConsult ? [{ id: 'consult-agent', title: 'Let this session ask…', run: () => consult(deps, sessionId) }] : []),
    ...(link.has('preview-agent-review') ? [{ id: 'review-work', title: 'Ask a review of its work…', run: () => page('agents.review') }] : []),
    ...(link.has('get-branch-report') ? [{ id: 'branch-checks', title: 'What this branch changed…', run: () => page('agents.branch') }] : []),
    ...(tried ? [{ id: 'compare-tries', title: 'Compare the two tries…', run: () => page('agents.duel') }] : []),
    ...answerItems(deps, sessionId, origin),
  ];
}
