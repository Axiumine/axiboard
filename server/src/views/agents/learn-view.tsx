// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of every question that writes a proposal for an agent: what it is about, then what would be sent and to whom,
// then the answer. Nothing is sent before Send and its yes, and Cancel or Escape stops a question.
import { askedWithText, LEARN_TITLES, LEARN_WORDS, sentSizeText } from '@axiboard/shared/agents-learn-words';
import type { AgentLearnPreview, AgentLearnRequest } from '@axiboard/shared/remote/dto-agents-learn';
import { useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useShell, useUnsaved } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { AnswersForm, DraftForm, ProjectForm } from './learn-drafts';
import { useLearnJob, type LearnJob } from './learn-job';
import { Proposals, SkillForm, Tidy } from './learn-results';
import { LearnSetup, type LearnMode } from './learn-setup';
import { cliName } from './model';
import { ReadPage } from './read-page';

const MODES: readonly LearnMode[] = ['session', 'describe', 'project', 'tidy', 'lessons'];

interface PreviewProps {
  readonly request: AgentLearnRequest;
  readonly preview: AgentLearnPreview;
  readonly job: LearnJob;
  readonly focused: boolean;
}

/** What would be sent, before it is: the CLI and the account, the company that gets it, and the text itself. */
function Preview({ request, preview, job, focused }: PreviewProps): ReactNode {
  const { dialogs } = useShell();
  const { cli, clis, text, provider } = preview;
  const send = async (): Promise<void> => {
    const asked = { title: `Send this to ${provider}?`, text: `${askedWithText(preview)} ${sentSizeText(preview)}`, yes: 'Send', danger: true, allows: true };
    if (await dialogs.confirm(asked)) job.send(preview);
  };
  const another = async (): Promise<void> => {
    const picked = await dialogs.pick({ title: 'Asked to', initial: cli, choices: clis.map((id) => ({ id, title: cliName(id) })) });
    for (const one of clis.filter((known) => known === picked && known !== cli)) job.prepare({ ...request, cli: one });
  };
  const lines = [{ text: `Asked to: ${cliName(cli)}`, strong: true }, { text: askedWithText(preview) }, { text: sentSizeText(preview) }, { text: '' }, { text: 'The text that is sent:', tone: 'accent' as const }, { text }];
  const keys = [{ key: 's', label: 'send', run: () => void send() }, ...(clis.length > 1 ? [{ key: 'c', label: 'another CLI', run: () => void another() }] : []), { key: 'escape', label: 'back', run: job.back }];
  return <ReadPage lines={lines} files={[]} focused={focused} keys={keys} />;
}

function Waiting({ words, job, focused }: Readonly<{ words: string; job: LearnJob; focused: boolean }>): ReactNode {
  useKeys(focused, [{ key: 'escape', label: 'cancel', run: job.back }]);
  return <Message text={words} tone="info" />;
}

interface Step {
  readonly job: LearnJob;
  readonly description: string;
  readonly focused: boolean;
}

function Result({ job, description, focused }: Step): ReactNode {
  const { navigation } = useShell();
  if (job.state.at !== 'result') return null;
  const { result, jobId } = job.state;
  const open = (id: string, tab: string): void => navigation.open('agents.page', { focusOn: { id, tab } });
  if (result.kind === 'questions') return <AnswersForm questions={result.questions} description={description} focused={focused} onAsk={job.prepare} />;
  if (result.kind === 'draft') return <DraftForm result={result} focused={focused} open={open} />;
  if (result.kind === 'project') return <ProjectForm result={result} focused={focused} open={open} apply={(choice) => job.apply(jobId, choice)} />;
  if (result.kind === 'skill') return <SkillForm result={result} focused={focused} close={() => navigation.close()} />;
  if (result.kind === 'tidy') return <Tidy result={result} focused={focused} apply={(choice) => job.apply(jobId, choice)} />;
  return <Proposals result={result} focused={focused} open={open} />;
}

function Learn({ mode, focus, focused }: Readonly<{ mode: LearnMode; focus: Readonly<Record<string, string>>; focused: boolean }>): ReactNode {
  const job = useLearnJob();
  const [description, setDescription] = useState('');
  const { state } = job;
  useUnsaved(state.at === 'sending' ? 'the question that waits for its answer' : null);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={LEARN_TITLES[mode]} tone="accent" />
      {job.error ? <Message text={job.error} tone="danger" /> : null}
      {state.at === 'setup' ? <LearnSetup mode={mode} focus={focus} focused={focused} onAsk={job.prepare} description={description} onDescription={setDescription} /> : null}
      {state.at === 'preparing' ? <Waiting words={LEARN_WORDS.preparing} job={job} focused={focused} /> : null}
      {state.at === 'ready' ? <Preview request={state.request} preview={state.preview} job={job} focused={focused} /> : null}
      {state.at === 'sending' ? <Waiting words={LEARN_WORDS.sending} job={job} focused={focused} /> : null}
      <Result job={job} description={description} focused={focused} />
    </box>
  );
}

export function LearnView({ target, focused }: ViewProps): ReactNode {
  const focus: Readonly<Record<string, string>> = target.focusOn ?? {};
  const mode = MODES.find((one) => one === focus['mode']) ?? 'describe';
  return <Learn key={JSON.stringify(focus)} mode={mode} focus={focus} focused={focused} />;
}
