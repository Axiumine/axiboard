// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's Learn dialog as a page: what the question is about, then what would be sent and to whom, then the
// answer. Nothing is sent before Send; leaving the page stops the question.

import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { useHandoff } from '@/agents/handoff';
import { useLearnJob, type LearnJob } from '@/agents/learn/useLearnJob';
import type { LearnMode } from '@/agents/routes';
import type { AgentTabKey } from '@/agents/tabs';
import { ErrorText, Hint } from '@/components/form';
import { LEARN_TITLES, LEARN_WORDS } from '@axiboard/shared/agents-learn-words';
import { SKILL_WORDS } from '@axiboard/shared/agents-knowledge-skills';
import { colors } from '@/theme';
import { AnswerFields, DraftResult, ProjectResult } from './LearnDrafts';
import { LearnPage, QuietButton, useLeaveGuard } from './LearnPage';
import { LearnPreview } from './LearnPreview';
import { ProposalsResult, TidyResult } from './LearnResults';
import { LearnSetup, type LearnPicks, type LearnTarget } from './LearnSetup';
import { SkillResult } from './SkillResult';

type Props = { mode: LearnMode; sessionId?: string; profileId?: string; projectId?: string; phaseId?: string };

const agentPage = (id: string, tab: AgentTabKey): Href => ({ pathname: '/agents/[id]', params: { id, tab } });

/** What was typed in the answer on screen, and the page asked before it goes; `open` leaves for an agent's page, `done` for the page before. */
function useAnswerGuard(job: LearnJob) {
  // The answer that was typed in: the next one starts untouched.
  const [edited, setEdited] = useState<unknown>(null);
  const [next, setNext] = useState<Href | 'back' | null>(null);
  const skill = job.state.at === 'result' && job.state.result.kind === 'skill';
  const dirty = job.state.at === 'result' && edited === job.state;
  useLeaveGuard(dirty && !next, skill ? SKILL_WORDS.discard : LEARN_WORDS.discard);
  // After the guard above has let go: the page takes the place of this one.
  useEffect(() => {
    if (next === 'back') router.back();
    else if (next) router.replace(next);
  }, [next]);
  return {
    touch: (isDirty = true) => setEdited(isDirty ? job.state : null),
    open: (profileId: string, tab: AgentTabKey) => setNext(agentPage(profileId, tab)),
    done: () => setNext('back'),
  };
}

type Step = { job: LearnJob; picks: LearnPicks; pick: (change: Partial<LearnPicks>) => void; guard: ReturnType<typeof useAnswerGuard> };

function Result({ job, picks, pick, guard }: Step) {
  if (job.state.at !== 'result') return null;
  const { result, jobId } = job.state;
  if (result.kind === 'questions') {
    const answer = (question: string, text: string) => {
      guard.touch();
      pick({ answers: { ...picks.answers, [question]: text } });
    };
    return <AnswerFields questions={result.questions} description={picks.description} answers={picks.answers} onAnswer={answer} onAsk={job.prepare} />;
  }
  if (result.kind === 'draft') return <DraftResult key={jobId} result={result} onEdit={guard.touch} onCreated={(id) => guard.open(id, 'settings')} />;
  if (result.kind === 'project') {
    return <ProjectResult key={jobId} result={result} busy={job.applying} onEdit={guard.touch} onCreate={(choice) => void job.apply(jobId, { kind: 'create', ...choice }).then((id) => id && guard.open(id, 'overview'))} />;
  }
  if (result.kind === 'skill') return <SkillResult key={jobId} result={result} onDirty={guard.touch} onSaved={guard.done} onCancel={() => router.back()} />;
  if (result.kind === 'tidy') return <TidyResult key={jobId} result={result} busy={job.applying} onApply={async (index) => !!(await job.apply(jobId, { kind: 'change', index }))} />;
  return <ProposalsResult result={result} onReview={(tab) => guard.open(result.profileId, tab)} />;
}

function Asking({ job }: { job: LearnJob }) {
  const { state } = job;
  if (state.at === 'preparing' || state.at === 'sending') {
    return (
      <>
        <ActivityIndicator color={colors.accent} />
        <Hint>{state.at === 'preparing' ? LEARN_WORDS.preparing : LEARN_WORDS.sending}</Hint>
      </>
    );
  }
  if (state.at !== 'ready') return null;
  return <LearnPreview preview={state.preview} onCli={(cli) => void job.prepare({ ...state.request, cli })} onBack={job.back} onSend={() => void job.send()} />;
}

export function LearnScreen(props: Props) {
  const text = useHandoff('learn');
  const job = useLearnJob();
  const [picks, setPicks] = useState<LearnPicks>(() => ({ description: text?.description ?? '', answers: {} }));
  const pick = (change: Partial<LearnPicks>) => setPicks((now) => ({ ...now, ...change }));
  const guard = useAnswerGuard(job);
  const target: LearnTarget = { ...props, phaseTitle: text?.phaseTitle };
  const { state } = job;
  // A skill to correct has its own Cancel.
  const hasEditor = state.at === 'result' && state.result.kind === 'skill';
  return (
    <LearnPage title={LEARN_TITLES[props.mode === 'skill' ? 'session' : props.mode]} needs="prepare-agent-learn">
      {state.at === 'setup' ? <LearnSetup target={target} picks={picks} pick={pick} onAsk={(request) => void job.prepare(request)} /> : null}
      <Asking job={job} />
      <Result job={job} picks={picks} pick={pick} guard={guard} />
      <ErrorText>{job.error}</ErrorText>
      {hasEditor ? null : <QuietButton label={state.at === 'result' ? 'Close' : 'Cancel'} onPress={() => router.back()} />}
    </LearnPage>
  );
}
