// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The blocks of an agent's overview: what it is for and runs with, its memory, its actions, what was counted in its
// sessions, its sessions of now and before, and what it receives.
import type { AgentAction, AgentMemory } from '@axiboard/shared/agent-knowledge';
import type { AgentProfile, AgentSessionRow } from '@axiboard/shared/agent-profile';
import { countOf } from '@axiboard/shared/agents-away-unattended';
import { usedPercent } from '@axiboard/shared/agents-knowledge-memory';
import { LEARNINGS_WORDS } from '@axiboard/shared/agents-learn-words';
import { PERMISSIONS } from '@axiboard/shared/agents-roster-settings';
import { CLI_GUIDES, contextParts } from '@axiboard/shared/agents-words-context';
import { memoryWords, permissionsText } from '@axiboard/shared/agents-words-overview';
import type { AgentLearning } from '@axiboard/shared/remote/dto-agents-knowledge';
import type { ReactNode } from 'react';
import { Bar } from '../../ui/bar';
import type { Loaded } from '../../ui/hooks';
import { Message, plainText } from '../../ui/kit';
import type { ContextAsked } from './context-text';
import { cliName } from './model';
import type { Need } from './overview-model';
import { ageOf, useLogin } from './reads';
import { sessionRow, type SessionNames } from './session-words';

/** The past sessions shown. */
const LAST = 5;

function Card({ title, meta = '', children }: Readonly<{ title: string; meta?: string; children: ReactNode }>): ReactNode {
  return (
    <box flexDirection="column" flexShrink={0} marginBottom={1}>
      <Message text={meta ? `${title} · ${meta}` : title} tone="accent" />
      {children}
    </box>
  );
}

/** What is said while it is read, or why it could not be. */
const Reading = ({ of }: Readonly<{ of: Loaded<unknown> }>): ReactNode => <Message text={of.error ?? 'Loading…'} />;

export function NeedsCard({ needs }: Readonly<{ needs: readonly Need[] }>): ReactNode {
  if (!needs.length) return null;
  return (
    <Card title="Needs you" meta={`${needs.length} to look at · n goes there`}>
      {needs.map((need) => (
        <Message key={need.id} text={`! ${need.title}`} tone="warning" />
      ))}
    </Card>
  );
}

export function FactsCard({ agent }: Readonly<{ agent: AgentProfile }>): ReactNode {
  const login = useLogin(agent.cli, agent.claudeConfigDir);
  return (
    <>
      <Card title="What it is for">
        <Message text={plainText(agent.role) || 'Not said yet: Settings › What it is for.'} tone="text" />
      </Card>
      <Card title="Runs with">
        <Message text={plainText(`${cliName(agent.cli)}, ${agent.model || 'default model'}, ${agent.effort || 'default'} effort`)} tone="text" />
        {login ? <Message text={`Account: ${login}`} /> : null}
        <Message text={`Permissions: ${permissionsText(agent, PERMISSIONS[agent.cli])}`} />
      </Card>
    </>
  );
}

export function MemoryCard({ memory }: Readonly<{ memory: Loaded<{ entries: readonly AgentMemory[]; used: number; budget: number }> }>): ReactNode {
  const { data } = memory;
  if (!data) {
    return (
      <Card title="Memory">
        <Reading of={memory} />
      </Card>
    );
  }
  return (
    <Card title="Memory">
      <box paddingLeft={1} flexShrink={0}>
        <Bar share={data.used / data.budget} width={20} text={`${usedPercent(data.used, data.budget)}% of what fits`} />
      </box>
      <Message text={memoryWords(data.entries, ageOf)} />
    </Card>
  );
}

export function ActionsCard({ actions }: Readonly<{ actions: Loaded<readonly AgentAction[]> }>): ReactNode {
  const { data } = actions;
  if (!data) {
    return (
      <Card title="Actions">
        <Reading of={actions} />
      </Card>
    );
  }
  const names = plainText(data.map((action) => action.name).join(', '));
  return (
    <Card title="Actions" meta={names ? 'r runs one' : ''}>
      <Message text={names || 'None yet: the Actions tab makes one.'} tone="text" />
    </Card>
  );
}

const learned = ({ subject, detail, noted }: AgentLearning, project: string): string => plainText([subject.slice(0, 80), detail, project, noted ? LEARNINGS_WORDS.noted : ''].filter(Boolean).join(' · '));

export function LearningsCard({ learnings, names }: Readonly<{ learnings: readonly AgentLearning[]; names: SessionNames }>): ReactNode {
  if (!learnings.length) return null;
  return (
    <Card title={LEARNINGS_WORDS.title} meta={`${LEARNINGS_WORDS.meta} · p proposes a note`}>
      {learnings.map((one) => (
        <Message key={`${one.projectId}:${one.kind}:${one.subject}`} text={learned(one, names.projects.get(one.projectId) ?? '')} tone="text" />
      ))}
    </Card>
  );
}

function SessionLine({ session, names }: Readonly<{ session: AgentSessionRow; names: SessionNames }>): ReactNode {
  const { mark, title, detail } = sessionRow(session, names);
  return <Message text={`${mark} ${title} · ${detail}`} tone="text" />;
}

export function SessionCards({ sessions, names }: Readonly<{ sessions: Loaded<{ rows: readonly AgentSessionRow[] }>; names: SessionNames }>): ReactNode {
  const rows = sessions.data?.rows ?? [];
  const working = rows.filter((session) => session.running);
  const past = rows.filter((session) => !session.running).slice(0, LAST);
  const empty = sessions.data ? <Message text="Nothing yet." /> : <Reading of={sessions} />;
  const lines = (list: readonly AgentSessionRow[]): ReactNode => (list.length ? list.map((session) => <SessionLine key={session.sessionId} session={session} names={names} />) : empty);
  return (
    <>
      <Card title="Open now" meta={`${countOf(working.length, 'session')}${rows.length ? ' · v opens one' : ''}`}>
        {lines(working)}
      </Card>
      <Card title="Last answers">{lines(past)}</Card>
    </>
  );
}

function Parts({ text }: Readonly<{ text: string }>): ReactNode {
  return contextParts(text).map((part) => (
    <box key={part.label} paddingLeft={1} flexShrink={0}>
      <Bar share={part.characters / text.length} width={12} text={`${part.characters.toLocaleString('en-US')} · ${part.label}`} />
    </box>
  ));
}

export function ReceivesCard({ agent, context }: Readonly<{ agent: AgentProfile; context: ContextAsked }>): ReactNode {
  const { data } = context.loaded;
  return (
    <Card title="What this agent receives" meta={data ? `${data.text.length.toLocaleString('en-US')} characters` : ''}>
      <Message text={`Added to what ${cliName(agent.cli)} already reads: ${CLI_GUIDES[agent.cli]} and the project stay as they are.`} />
      {data ? <Parts text={data.text} /> : <Reading of={context.loaded} />}
      <Message text={`${context.project} · x shows the exact text, in the project you pick`} />
    </Card>
  );
}
