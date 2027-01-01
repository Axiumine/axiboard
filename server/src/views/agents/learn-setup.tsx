// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a question is about, picked before it is prepared: the session and the agent, the project, or the description of
// the agent the user wants.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { ADD_PROJECT_FOR_SESSION } from '@axiboard/shared/agents-actions-text';
import { LEARN_WORDS, lessonsText, SESSION_DRAFTS } from '@axiboard/shared/agents-learn-words';
import type { AgentLearnRequest } from '@axiboard/shared/remote/dto-agents-learn';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { createElement, type ReactNode } from 'react';
import { present } from '../../../../src/common/present';
import type { Choice } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, plainText, State, type Field, type FormValues } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { sessionsOf } from '../../ui/sidebar-model';
import { useEdits } from '../sessions/options-form';
import { ask, useAgents } from './data';

export type LearnMode = 'session' | 'describe' | 'project' | 'tidy' | 'lessons';

interface SetupProps {
  readonly mode: LearnMode;
  /** What the view was opened with: a session, an agent, a project, a phase. */
  readonly focus: Readonly<Record<string, string>>;
  readonly focused: boolean;
  readonly onAsk: (request: AgentLearnRequest) => void;
  readonly description: string;
  readonly onDescription: (text: string) => void;
}

interface FormOfProps {
  readonly fields: readonly Field[];
  readonly focused: boolean;
  readonly keep: (values: FormValues, changed: string) => void;
  readonly submit: (values: FormValues) => void;
}

function SetupForm({ fields, focused, keep, submit }: FormOfProps): ReactNode {
  const { navigation } = useShell();
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={LEARN_WORDS.seeFirst} />
      <Form fields={fields} focused={focused} onChange={keep} onSubmit={submit} onCancel={() => navigation.close()} submitLabel="Continue" />
    </box>
  );
}

/** The first of the agents unless the one asked for is among them. */
function agentField(agents: readonly AgentProfileRow[], asked: string | undefined, typed: unknown): Field {
  const first = present(agents[0], 'agent').id;
  const value = typeof typed === 'string' ? typed : (agents.find((one) => one.id === asked)?.id ?? first);
  return { kind: 'choice', id: 'agent', label: 'For the agent', value, choices: agents.map((one) => ({ id: one.id, title: plainText(one.name) })) };
}

/** The sessions of the agent that is picked, then the others of the computer. */
function useSessionChoices(profileId: string): Choice[] {
  const store = useLiveSessions();
  const own = useLoaded(`learn-sessions:${profileId}`, async (link) => (await ask(link, 'get-agent-sessions', profileId, 0)).rows);
  const mine = (own.data ?? []).map((row) => ({ id: row.sessionId, title: plainText(row.title || 'New session') }));
  const taken = new Set(mine.map((one) => one.id));
  const others = sessionsOf(store).filter((session) => session.type !== 'terminal' && !taken.has(session.sessionId));
  return [...mine, ...others.slice(0, 100).map((session) => ({ id: session.sessionId, title: plainText(sessionTitle(session)) }))];
}

type AgentsProps = SetupProps & { readonly agents: readonly AgentProfileRow[] };

/** What the desktop's field takes of a description. */
const MOST_DESCRIPTION = 4000;

function SessionSetup({ focus, focused, onAsk, agents }: AgentsProps): ReactNode {
  const { dialogs } = useShell();
  const { values, keep } = useEdits();
  const agent = agentField(agents, focus['profileId'], values['agent']);
  const choices = useSessionChoices(String(agent.value));
  const named = focus['sessionId'];
  // A field of its own for each agent: the form would keep showing a session picked from another agent's list.
  const field = `session:${String(agent.value)}`;
  const picked = choices.find((one) => one.id === values[field]) ?? choices[0];
  const session = named ?? picked?.id ?? '';
  const draft = typeof values['draft'] === 'string' ? values['draft'] : (focus['what'] ?? 'session');
  const which: Field[] = named ? [] : [{ kind: 'choice', id: field, label: 'Session', value: session, choices }];
  const drafts: Field = { kind: 'choice', id: 'draft', label: 'Draft', value: draft, choices: SESSION_DRAFTS.map(({ id, name }) => ({ id, title: name })), help: LEARN_WORDS.sessionSent };
  const submit = (): void => {
    if (session) onAsk({ kind: draft === 'skill' ? 'skill' : 'session', sessionId: session, profileId: String(agent.value) });
    else dialogs.notice('There is no session to learn from.', 'error');
  };
  return <SetupForm fields={[...which, agent, drafts]} focused={focused} keep={keep} submit={submit} />;
}

function LessonsSetup({ focus, focused, onAsk, agents }: AgentsProps): ReactNode {
  const { values, keep } = useEdits();
  const agent = agentField(agents, focus['profileId'], values['agent']);
  const submit = (): void => onAsk({ kind: 'lessons', projectId: String(focus['projectId']), phaseId: String(focus['phaseId']), profileId: String(agent.value) });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(lessonsText(String(focus['phaseTitle'])))} tone="text" />
      <SetupForm fields={[agent]} focused={focused} keep={keep} submit={submit} />
    </box>
  );
}

function ProjectSetup({ focus, focused, onAsk }: SetupProps): ReactNode {
  const { values, keep } = useEdits();
  const { projects } = useLiveSessions();
  const open = projects.filter((project) => project.status !== 'done').toSorted((a, b) => a.name.localeCompare(b.name));
  const [first] = open;
  if (!first) return <Message text={ADD_PROJECT_FOR_SESSION} />;
  const value = typeof values['project'] === 'string' ? values['project'] : (focus['projectId'] ?? first.id);
  const field: Field = { kind: 'choice', id: 'project', label: 'Project', value, choices: open.map(({ id, name }) => ({ id, title: name })), help: LEARN_WORDS.projectRead };
  return <SetupForm fields={[field]} focused={focused} keep={keep} submit={() => onAsk({ kind: 'project', projectId: value })} />;
}

function DescribeSetup({ focused, onAsk, description, onDescription }: SetupProps): ReactNode {
  const { dialogs } = useShell();
  const field: Field = { kind: 'text', id: 'description', label: LEARN_WORDS.describeAsk, value: description, multiline: true };
  const submit = (): void => {
    if (!description.trim()) dialogs.notice(LEARN_WORDS.describeAsk, 'error');
    else if (description.length > MOST_DESCRIPTION) dialogs.notice(`At most ${MOST_DESCRIPTION} characters.`, 'error');
    else onAsk({ kind: 'questions', description });
  };
  return <SetupForm fields={[field]} focused={focused} keep={(all) => onDescription(String(all['description']))} submit={submit} />;
}

function TidySetup({ focus, focused, onAsk }: SetupProps): ReactNode {
  useKeys(focused, [{ key: 'return', label: 'continue', run: () => onAsk({ kind: 'tidy', profileId: String(focus['profileId']) }) }]);
  return <Message text={LEARN_WORDS.tidySent} tone="text" />;
}

/** The modes that are for an agent of the user's. */
function ForAnAgent(props: SetupProps): ReactNode {
  const agents = useAgents();
  return (
    <State of={agents}>
      {(rows) => {
        const active = rows.filter((agent) => agent.status === 'active');
        const Setup = props.mode === 'session' ? SessionSetup : LessonsSetup;
        return active.length ? createElement(Setup, { ...props, agents: active }) : <Message text={LEARN_WORDS.noAgent} />;
      }}
    </State>
  );
}

export function LearnSetup(props: SetupProps): ReactNode {
  const { mode } = props;
  if (mode === 'project') return <ProjectSetup {...props} />;
  if (mode === 'describe') return <DescribeSetup {...props} />;
  if (mode === 'tidy') return <TidySetup {...props} />;
  return <ForAnAgent {...props} />;
}
