// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog of every question that writes a proposal for an agent: what it is about, then what would be sent and to
// whom, then the answer. Nothing is sent before Send, and Cancel or Escape stops a question.
import { useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { confirmOnTarget } from '../../ui/overlay-target';
import { useGlobalEvent } from '../sidebar/owner-document';
import type { LearnRequest } from './learn-dialog';
import { useLearnJob, type LearnJob, type LearnState } from './learn-job';
import { DraftResult, ProjectResult } from './LearnDrafts';
import { LearnPreview } from './LearnPreview';
import { ProposalsResult, SkillResult, TidyResult } from './LearnResults';
import { AnswersSetup, DescribeSetup, LessonsSetup, ProjectSetup, SessionSetup } from './LearnSetup';

interface Props {
  request: LearnRequest;
  agents: readonly AgentProfileRow[];
  /** Opens an agent's page on a tab; null in a window that has none. */
  openPage: ((profileId: string, tab: string) => void) | null;
  onClose: () => void;
}

const TITLES: Record<LearnRequest['mode'], string> = {
  session: 'Learn from a session',
  describe: 'Describe an agent',
  project: 'An agent from a project',
  tidy: 'Tidy up the memory',
  lessons: 'Draw the lessons',
};

interface Step {
  job: LearnJob;
  description: string;
  setDescription: (text: string) => void;
}

function Setup({ request, agents, job, description, setDescription }: Readonly<Props & Step>): ReactElement {
  if (request.mode === 'session') return <SessionSetup request={request} agents={agents} onAsk={job.prepare} />;
  if (request.mode === 'lessons') return <LessonsSetup request={request} agents={agents} onAsk={job.prepare} />;
  if (request.mode === 'project') return <ProjectSetup request={request} agents={agents} onAsk={job.prepare} />;
  if (request.mode === 'describe') return <DescribeSetup description={description} onDescription={setDescription} onAsk={() => job.prepare({ kind: 'questions', description })} />;
  return (
    <div className="agp-form-row">
      <span className="agp-dim">The entries that are not pinned are sent. You see them first.</span>
      <span className="ws-flex" />
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-learn-continue" onClick={() => job.prepare({ kind: 'tidy', profileId: request.profileId })}>
        Continue
      </button>
    </div>
  );
}

function Result({ job, description, openPage, onClose }: Readonly<Props & Step>): ReactElement | null {
  if (job.state.at !== 'result') return null;
  const { result, jobId } = job.state;
  const open = (profileId: string, tab: string): void => {
    onClose();
    openPage?.(profileId, tab);
  };
  if (result.kind === 'questions') return <AnswersSetup questions={result.questions} description={description} onAsk={job.prepare} />;
  if (result.kind === 'draft') return <DraftResult result={result} onCreated={(id) => open(id, 'settings')} />;
  if (result.kind === 'project') {
    return <ProjectResult result={result} onCreate={(choice) => void job.apply(jobId, { kind: 'create', ...choice }).then((id) => id && open(id, 'overview'))} />;
  }
  if (result.kind === 'skill') return <SkillResult result={result} onClose={onClose} />;
  if (result.kind === 'tidy') return <TidyResult result={result} onApply={async (index) => !!(await job.apply(jobId, { kind: 'change', index }))} />;
  return <ProposalsResult result={result} onReview={openPage ? (tab) => open(result.profileId, tab) : null} />;
}

function Asking({ job }: Readonly<{ job: LearnJob }>): ReactElement | null {
  const { state } = job;
  if (state.at === 'preparing') return <p role="status">Reading what would be sent…</p>;
  if (state.at === 'sending') return <p role="status">Waiting for the answer…</p>;
  if (state.at !== 'ready') return null;
  const { request, preview } = state;
  return <LearnPreview preview={preview} onCli={(cli) => job.prepare({ ...request, cli })} />;
}

/** Back and Send of the text on screen, on the line of Cancel. */
function SendButtons({ job }: Readonly<{ job: LearnJob }>): ReactElement | null {
  if (job.state.at !== 'ready') return null;
  const { preview } = job.state;
  return (
    <>
      <button type="button" className="ws-btn ws-btn--sm" onClick={job.back}>
        Back
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-learn-send" onClick={() => job.send(preview)}>
        Send
      </button>
    </>
  );
}

/** Whether the answer on screen was typed in, and the Close that asks before it drops that. */
function useEditedAnswer(state: LearnState, onClose: () => void): { touch: () => void; close: () => void } {
  // The answer that was typed in: the next one starts untouched.
  const edited = useRef<LearnState | null>(null);
  const touch = (): void => {
    edited.current = state;
  };
  const close = (): void => {
    if (edited.current !== state || confirmOnTarget('Discard what you changed in this answer?')) onClose();
  };
  return { touch, close };
}

export function LearnDialog(props: Readonly<Props>): ReactElement {
  const job = useLearnJob();
  const [description, setDescription] = useState('');
  const title = TITLES[props.request.mode];
  const needsAgent = props.request.mode === 'session' || props.request.mode === 'lessons';
  useGlobalEvent('document', 'keydown', (event: KeyboardEvent) => {
    // An answer on screen may hold corrections: it goes with Close alone.
    if (event.key === 'Escape' && job.state.at !== 'result') props.onClose();
  });
  const step = { job, description, setDescription };
  const answer = useEditedAnswer(job.state, props.onClose);
  // A skill to correct is in an editor, which closes by its own Cancel.
  const hasEditor = job.state.at === 'result' && job.state.result.kind === 'skill';
  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog agp-askdlg agp-learn" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {needsAgent && !props.agents.length ? <p>Create an agent in the Agents tab first.</p> : null}
        {job.state.at === 'setup' && !(needsAgent && !props.agents.length) ? <Setup {...props} {...step} /> : null}
        <Asking job={job} />
        <div style={{ display: 'contents' }} onChange={answer.touch}>
          <Result {...props} {...step} />
        </div>
        <div className="session-config-error" role="alert" hidden={!job.error}>
          {job.error}
        </div>
        <div className="new-session-actions" hidden={hasEditor}>
          <button type="button" className="new-session-cancel-btn" onClick={answer.close}>
            {job.state.at === 'result' ? 'Close' : 'Cancel'}
          </button>
          <SendButtons job={job} />
        </div>
      </div>
    </div>
  );
}
