// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of an agent's overview: go to what waits, propose a note, run an action, open a session. "h" and "w" are of
// the work handed over (views/away/card.tsx).
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import type { AgentSessionRow } from '@axiboard/shared/agent-profile';
import { LEARNINGS_WORDS } from '@axiboard/shared/agents-learn-words';
import type { Project } from '@axiboard/shared/remote/dto';
import type { AgentLearning } from '@axiboard/shared/remote/dto-agents-knowledge';
import { runAction } from '../../ui/agent-action';
import { attempt } from '../../ui/attempt';
import type { KeyBinding, Navigation } from '../../ui/contract';
import { plainText } from '../../ui/kit';
import type { Shell } from '../../ui/hooks';
import { request } from './data';
import { mayStartSessions } from './model';
import { newSessionWith } from './list-actions';
import type { Need } from './overview-model';
import { sessionRow, type SessionNames } from './session-words';
import type { TabProps } from './tab-props';

export interface OverviewShown {
  readonly needs: readonly Need[];
  /** What was counted in its sessions and is no note yet. */
  readonly unnoted: readonly AgentLearning[];
  readonly actions: readonly AgentAction[];
  readonly sessions: readonly AgentSessionRow[];
  readonly names: SessionNames;
}

export interface OverviewHost extends Pick<Shell, 'link' | 'dialogs'> {
  readonly navigation: Navigation;
  readonly projects: readonly Project[];
  readonly visit: (sessionId: string) => void;
  /** Reads the overview again. */
  readonly again: () => void;
  readonly see: () => void;
}

interface Asked {
  readonly props: TabProps;
  readonly shown: OverviewShown;
  readonly host: OverviewHost;
}

async function goThere({ props, shown, host }: Asked): Promise<void> {
  const picked = await host.dialogs.pick({ title: 'Needs you', choices: shown.needs.map(({ id, title }) => ({ id, title })) });
  const need = shown.needs.find((one) => one.id === picked);
  if (need) props.go(need.section);
}

const learningId = ({ projectId, kind, subject }: AgentLearning): string => JSON.stringify([projectId, kind, subject]);

/** The note becomes a proposal, to accept or change in Memory. */
async function propose({ props, shown, host }: Asked): Promise<void> {
  const { link, dialogs } = host;
  const picked = await dialogs.pick({ title: LEARNINGS_WORDS.propose, choices: shown.unnoted.map((one) => ({ id: learningId(one), title: plainText(one.subject), detail: plainText(one.detail) })) });
  const learning = shown.unnoted.find((one) => learningId(one) === picked);
  if (!learning) return;
  const { projectId, kind, subject } = learning;
  const done = await attempt(dialogs, () => request(link, 'propose-agent-note', props.agent.id, { projectId, kind, subject }));
  host.again();
  if (done) props.go('memory');
}

async function run({ shown, host }: Asked): Promise<void> {
  const picked = await host.dialogs.pick({ title: 'Run an action', choices: shown.actions.map(({ id, name }) => ({ id, title: plainText(name) })) });
  const action = shown.actions.find((one) => one.id === picked);
  if (action) await runAction(host, action);
}

async function visit({ shown, host }: Asked): Promise<void> {
  const choices = shown.sessions.map((session) => {
    const { mark, title, detail } = sessionRow(session, shown.names);
    return { id: session.sessionId, title: `${mark} ${title}`, detail };
  });
  const picked = await host.dialogs.pick({ title: 'Open a session', choices });
  if (picked !== null) host.visit(picked);
}

export function overviewKeys(asked: Asked): KeyBinding[] {
  const { props, shown, host } = asked;
  const may = mayStartSessions(props.agent);
  const key = (on: boolean, binding: KeyBinding): KeyBinding[] => (on ? [binding] : []);
  return [
    ...key(shown.needs.length > 0, { key: 'n', label: 'go to what waits', run: () => void goThere(asked) }),
    ...key(shown.unnoted.length > 0, { key: 'p', label: 'propose a note', run: () => void propose(asked) }),
    ...key(may && shown.actions.length > 0, { key: 'r', label: 'run an action', run: () => void run(asked) }),
    ...key(shown.sessions.length > 0, { key: 'v', label: 'open a session', run: () => void visit(asked) }),
    { key: 'x', label: 'see the exact text', run: host.see },
    ...key(may, { key: 'return', label: 'new session', run: () => newSessionWith(host, props.agent.id) }),
  ];
}
