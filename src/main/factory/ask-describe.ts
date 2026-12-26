// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ask-describe.ts: what the user reads before confirming an action that Ask the factory proposed. The engine writes it from
// the validated action itself, in plain words (the job's title, the words that will be sent, the work items with their
// titles), never from what the model called the action: the model reads job titles that strangers wrote, so its label could
// say one thing and the action do another.
import type { FactoryJob, FactoryLevel, HumanAction, WorkItem } from '../../common/factory/types';

const TITLE_CHARS = 120;

/** A title written by someone else, on one line, cut short and in quotes (JSON's, so a quote inside it cannot end the quote early). */
function titled(title: string): string {
  const line = title.replace(/\s+/g, ' ').trim();
  return JSON.stringify(line.length > TITLE_CHARS ? `${line.slice(0, TITLE_CHARS)}...` : line);
}

/** The job as the user knows it: its title and its id. */
const jobName = (job: FactoryJob): string => `the job ${titled(job.item.title)} (${job.id})`;

/** What a person's action does to a job, with the words it sends in full. */
function describeJobAction(job: FactoryJob, action: HumanAction): string {
  const name = jobName(job);
  switch (action.op) {
    case 'answer':
      return `Answer the question of ${name} with this text, and the job goes on:\n${action.text}`;
    case 'feedback':
      if (job.stage === 'build') return `Send a message to the builder of ${name}, which is at work: it stops, reads this text and goes on in the same round:\n${action.text}`;
      return `Send feedback to ${name}: the builder works on its branch again, in a new round, with this text as its first priority:\n${action.text}`;
    case 'retry':
      return `Run again the stage of ${name} that did not finish.`;
    case 'reject': {
      const reason = action.reason === '' ? '' : `\nReason:\n${action.reason}`;
      return `Reject ${name} for good: ${job.pr === undefined ? 'its worktree and branch are deleted' : 'its pull request is closed and its worktree and branch are deleted'}.${reason}`;
    }
    case 'stop':
      return `Stop ${name}: its running stage is killed, and it stays stopped until you retry or reject it.`;
    case 'approve-spec':
      return `Approve the spec of ${name}: the build starts from it.`;
  }
}

/** One work item to queue: its key and title, and a warning when a stranger wrote it and nobody who can write vouched for it. */
function itemLine(item: Pick<WorkItem, 'key' | 'title' | 'source' | 'provenance'>): string {
  const stranger = item.source === 'issue' && !item.provenance.trusted;
  const warning = stranger ? ' (a GitHub issue that nobody who can write to the repository labeled: its text is from a stranger)' : '';
  return `- ${item.key}: ${titled(item.title)}${warning}`;
}

/** What a job does at each level it may run at. */
const LEVEL_DOES: Readonly<Record<FactoryLevel, string>> = {
  spec: 'each one is written up as a spec by an agent, and the build waits for your approval',
  pr: 'each one is built by an agent, which writes code and opens a pull request',
  merge: 'each one is built by an agent, which writes code, opens a pull request and merges it when the checks pass',
};

/** What queueing work items does at `level`: each becomes a job, and the level says how far it goes. */
function describeEnqueue(items: Pick<WorkItem, 'key' | 'title' | 'source' | 'provenance'>[], level: FactoryLevel): string {
  const many = items.length === 1 ? 'this work item as a job' : `these ${items.length} work items as jobs`;
  return `Queue ${many}; ${LEVEL_DOES[level]}:\n${items.map(itemLine).join('\n')}`;
}

const PAUSE = 'Pause the factory: no new stage starts until you resume it. Running stages go on.';
const STOP_ALL = 'Stop the jobs that are running: their stages are killed, and the factory is paused. Jobs that wait for you, and queued ones, stay as they are.';

export { PAUSE, STOP_ALL, describeEnqueue, describeJobAction };
