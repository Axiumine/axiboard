// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Overview: what waits for the user, what the agent is and runs with, its week and what goes on with nobody there, its
// memory and actions, its sessions of now and before, and what it receives at the start of a session.
import type { ReactNode } from 'react';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Scroll } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { AwayCard } from '../away/card';
import { ContextText, useContextText, type ContextAsked } from './context-text';
import { ask, CHANGES, request } from './data';
import { ActionsCard, FactsCard, LearningsCard, MemoryCard, NeedsCard, ReceivesCard, SessionCards } from './overview-cards';
import { overviewKeys, type OverviewHost, type OverviewShown } from './overview-keys';
import { needsOf } from './overview-model';
import { sessionNamer, useActions, useMemory, useOpenSession, useSkills, useTrials } from './reads';
import type { TabProps } from './tab-props';

/** Everything the overview reads of the agent. */
function useReads(id: string) {
  return {
    memory: useMemory(id),
    skills: useSkills(id),
    trials: useTrials(id),
    actions: useActions(id),
    sessions: useLoaded(`agent-recent:${id}`, (link) => ask(link, 'get-agent-sessions', id, 0), CHANGES),
    learnings: useLoaded(`agent-learnings:${id}`, (link) => request(link, 'get-agent-learnings', id), CHANGES),
  };
}

type Reads = ReturnType<typeof useReads>;

function shownOf({ agent }: TabProps, reads: Reads, names: OverviewShown['names']): OverviewShown {
  const memory = reads.memory.data?.entries ?? [];
  return {
    needs: needsOf({ approved: agent.approved, rewritten: !!reads.trials.data?.proposal, memory, skills: reads.skills.data ?? [] }),
    unnoted: (reads.learnings.data ?? []).filter((one) => !one.noted),
    actions: reads.actions.data ?? [],
    sessions: reads.sessions.data?.rows ?? [],
    names,
  };
}

function useHost(reads: Reads, context: ContextAsked): OverviewHost {
  const { link, dialogs, navigation } = useShell();
  const { projects } = useLiveSessions();
  const visit = useOpenSession();
  return { link, dialogs, navigation, projects, visit, again: reads.learnings.reload, see: context.see };
}

interface CardsProps {
  readonly props: TabProps;
  readonly reads: Reads;
  readonly shown: OverviewShown;
  readonly context: ContextAsked;
}

function Cards({ props, reads, shown, context }: CardsProps): ReactNode {
  const { agent, focused } = props;
  return (
    <Scroll focused={focused} wrap>
      <NeedsCard needs={shown.needs} />
      <FactsCard agent={agent} />
      <box flexDirection="column" flexShrink={0} marginBottom={1}>
        <AwayCard agent={agent} focused={focused} />
      </box>
      <MemoryCard memory={reads.memory} />
      <ActionsCard actions={reads.actions} />
      <LearningsCard learnings={reads.learnings.data ?? []} names={shown.names} />
      <SessionCards sessions={reads.sessions} names={shown.names} />
      <ReceivesCard agent={agent} context={context} />
    </Scroll>
  );
}

export function OverviewTab(props: TabProps): ReactNode {
  const { agent, focused } = props;
  const store = useLiveSessions();
  const reads = useReads(agent.id);
  const context = useContextText(agent.id);
  const shown = shownOf(props, reads, { projects: new Map(store.projects.map((project) => [project.id, project.name])), session: sessionNamer(store) });
  const host = useHost(reads, context);
  useKeys(focused && !context.shown, overviewKeys({ props, shown, host }));
  if (context.shown) return <ContextText context={context} focused={focused} />;
  return <Cards props={props} reads={reads} shown={shown} context={context} />;
}
