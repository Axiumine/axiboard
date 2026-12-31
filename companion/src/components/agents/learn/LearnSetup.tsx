// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a question is about, picked before it is prepared. The picks are kept by the screen, so that they are there
// again after Back or a refusal.

import { useActiveAgents, useSessionChoices, useStartProjects } from '@/agents/learn/useLearnChoices';
import type { LearnMode } from '@/agents/routes';
import { ErrorText, Field, Hint, Label, PrimaryButton, SelectRow } from '@/components/form';
import { useProjectPlan } from '@/projects/queries';
import { useConnection } from '@/store/connection';
import { LEARN_WORDS, lessonsText, SESSION_DRAFTS } from '@axiboard/shared/agents-learn-words';
import type { AgentLearnRequest } from '@axiboard/shared/remote/dto-agents-learn';

export type LearnTarget = { mode: LearnMode; sessionId?: string; profileId?: string; projectId?: string; phaseId?: string; phaseTitle?: string };

export type LearnPicks = { agent?: string; draft?: string; session?: string; project?: string; description: string; answers: Record<string, string> };

type SetupProps = { target: LearnTarget; picks: LearnPicks; pick: (change: Partial<LearnPicks>) => void; onAsk: (request: AgentLearnRequest) => void };

function Continue({ ready, onPress }: { ready: boolean; onPress: () => void }) {
  const online = useConnection((s) => s.status.state === 'online');
  return (
    <>
      <Hint>{LEARN_WORDS.seeFirst}</Hint>
      <PrimaryButton label="Continue" disabled={!ready || !online} onPress={onPress} />
    </>
  );
}

/** The agent of the request, or the one picked, while it is offered; else the first. */
const kept = (choices: readonly { key: string }[], wanted: string | undefined): string => (choices.some((one) => one.key === wanted) ? wanted! : (choices[0]?.key ?? ''));

function AgentPick({ agents, selected, pick }: { agents: ReturnType<typeof useActiveAgents>; selected: string; pick: SetupProps['pick'] }) {
  return (
    <>
      <Label>For the agent</Label>
      <SelectRow title="For the agent" choices={agents.choices} selected={selected} onSelect={(agent) => pick({ agent })} loading={!agents.read && !agents.error} />
    </>
  );
}

function SessionSetup({ target, picks, pick, onAsk }: SetupProps) {
  const agents = useActiveAgents();
  const agent = kept(agents.choices, picks.agent ?? target.profileId);
  const draft = picks.draft ?? (target.mode === 'skill' ? 'skill' : 'session');
  const sessions = useSessionChoices(target.sessionId ? '' : agent);
  // A session picked from another agent's list, and not in this one, is let go; the one the request names stays.
  const session = target.sessionId ?? kept(sessions, picks.session);
  if (agents.read && !agents.choices.length) return <Hint>{LEARN_WORDS.noAgent}</Hint>;
  return (
    <>
      <ErrorText>{agents.error?.message}</ErrorText>
      {target.sessionId ? null : (
        <>
          <Label>Session</Label>
          <SelectRow title="Session" choices={sessions} selected={session} onSelect={(next) => pick({ session: next })} />
        </>
      )}
      <AgentPick agents={agents} selected={agent} pick={pick} />
      <Label>Draft</Label>
      <SelectRow title="Draft" choices={SESSION_DRAFTS.map(({ id, name }) => ({ key: id, label: name }))} selected={draft} onSelect={(next) => pick({ draft: next })} />
      <Hint>{LEARN_WORDS.sessionSent}</Hint>
      <Continue ready={!!session && !!agent} onPress={() => onAsk({ kind: draft === 'skill' ? 'skill' : 'session', sessionId: session, profileId: agent })} />
    </>
  );
}

/** The title of the phase, from the screen before or from the project's plan. */
function usePhaseTitle({ projectId, phaseId, phaseTitle }: LearnTarget): string | undefined {
  const plan = useProjectPlan(phaseTitle ? undefined : projectId).data;
  return phaseTitle ?? plan?.plan.phases.find((phase) => phase.id === phaseId)?.title;
}

function LessonsSetup({ target, picks, pick, onAsk }: SetupProps) {
  const agents = useActiveAgents();
  const agent = kept(agents.choices, picks.agent);
  const title = usePhaseTitle(target);
  const { projectId, phaseId } = target;
  if (agents.read && !agents.choices.length) return <Hint>{LEARN_WORDS.noAgent}</Hint>;
  return (
    <>
      <ErrorText>{agents.error?.message}</ErrorText>
      {title ? <Hint>{lessonsText(title)}</Hint> : null}
      <AgentPick agents={agents} selected={agent} pick={pick} />
      <Continue ready={!!agent && !!projectId && !!phaseId} onPress={() => onAsk({ kind: 'lessons', projectId: projectId!, phaseId: phaseId!, profileId: agent })} />
    </>
  );
}

function ProjectSetup({ target, picks, pick, onAsk }: SetupProps) {
  const projects = useStartProjects();
  const project = picks.project ?? target.projectId ?? projects.choices[0]?.key ?? '';
  return (
    <>
      <ErrorText>{projects.error?.message}</ErrorText>
      <Label>Project</Label>
      <SelectRow title="Project" choices={projects.choices} selected={project} onSelect={(next) => pick({ project: next })} loading={projects.loading} />
      <Hint>{LEARN_WORDS.projectRead}</Hint>
      <Continue ready={!!project} onPress={() => onAsk({ kind: 'project', projectId: project })} />
    </>
  );
}

function DescribeSetup({ picks, pick, onAsk }: SetupProps) {
  return (
    <>
      <Label>{LEARN_WORDS.describeAsk}</Label>
      <Field value={picks.description} onChangeText={(description) => pick({ description })} multiline maxLength={4000} autoFocus autoCapitalize="sentences" autoCorrect spellCheck accessibilityLabel={LEARN_WORDS.describeAsk} />
      <Continue ready={!!picks.description.trim()} onPress={() => onAsk({ kind: 'questions', description: picks.description })} />
    </>
  );
}

function TidySetup({ target, onAsk }: SetupProps) {
  const online = useConnection((s) => s.status.state === 'online');
  return (
    <>
      <Hint>{LEARN_WORDS.tidySent}</Hint>
      <PrimaryButton label="Continue" disabled={!target.profileId || !online} onPress={() => onAsk({ kind: 'tidy', profileId: target.profileId! })} />
    </>
  );
}

const SETUPS = { session: SessionSetup, skill: SessionSetup, lessons: LessonsSetup, project: ProjectSetup, describe: DescribeSetup, tidy: TidySetup };

export function LearnSetup(props: SetupProps) {
  const Body = SETUPS[props.target.mode];
  return <Body {...props} />;
}
