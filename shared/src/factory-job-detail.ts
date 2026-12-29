// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { isLocalReady, localMergeHint, runCostText } from './factory-board-model';
import { MODE_OF, builtOnClaude, builtOnNote, drawerActions, drawerLabel, factsOf, rejectedNote, type ComposerMode, type DrawerAction, type Fact } from './factory-job-actions';
import { FILE_NOTES, type FileAnswer } from './factory-log-text';
import { PROVIDER_LABELS } from './factory-labels';
import type { FactoryJobDto, FactoryRemoteAction, FactoryStateDto } from './remote/dto-factory';
import { directRequest } from './factory-jobs-rows';

// One job of the Factory tab as its screen draws it: where it is, what ran each stage, what the user can do to it, and its files.
// Every word and rule is the desktop's drawer (@axiboard/shared/factory-*). Pure: components/factory/FactoryJobDetail.tsx draws it.

/** A run of a stage, as a row of the runs table. */
type RunRow = { key: string; stage: string; provider: string; model: string; cost: string; at: string };

function runRows(job: Pick<FactoryJobDto, 'runs'>): RunRow[] {
  return (job.runs ?? []).map((run) => ({
    key: `${run.at}:${run.stage}`,
    stage: run.stage,
    provider: PROVIDER_LABELS[run.provider],
    model: run.model,
    cost: runCostText(run),
    at: run.at,
  }));
}

/** A button of a job's screen: what it is called, and the words it asks for first (none for Stop and Retry). */
type DetailButton = { action: DrawerAction; label: string; mode: ComposerMode | null };

/** What the screen of a job shows besides its facts and runs. */
type JobDetail = {
  title: string;
  /** "Rejected: <reason>". */
  rejected: string | null;
  facts: Fact[];
  runs: RunRow[];
  /** For a job with no pull request: where its branch is and the command that merges it. */
  merge: { text: string; command: string } | null;
  buttons: DetailButton[];
  /** The builder's Claude Code session, which the phone opens among its own sessions. */
  sessionId: string | null;
  /** "Built on Codex" for a job another provider built. */
  builtOn: string | null;
};

/** Whether the computer takes a message for a builder at work: one that has no rules in its settings is older than that, and refuses it. */
const takesMessages = (state: Pick<FactoryStateDto, 'settings'>): boolean => state.settings?.rules !== undefined;

function detailOf(job: FactoryJobDto, messages = false): JobDetail {
  return {
    title: job.title,
    rejected: rejectedNote(job),
    facts: factsOf(job),
    runs: runRows(job),
    merge: isLocalReady(job) ? localMergeHint(job) : null,
    buttons: drawerActions(job, { messages }).map((action) => ({ action, label: drawerLabel(job, action), mode: MODE_OF[action] ?? null })),
    sessionId: builtOnClaude(job) && job.builderSessionId ? job.builderSessionId : null,
    builtOn: builtOnNote(job),
  };
}

/** The request a button of the job's screen sends at once (Stop, Retry), or null for one that asks for words first. */
function detailRequest(job: Pick<FactoryJobDto, 'id' | 'stage'>, action: DrawerAction): FactoryRemoteAction | null {
  return action === 'stop' || action === 'retry' ? directRequest(job, action) : null;
}

/** What a list of files, or one file, is showing: waiting for the computer, its answer, or why there is none. */
type FilesView = { kind: 'note'; text: string; error: boolean } | { kind: 'names'; names: string[] };

/** The list of a job's files: its names, "No files yet.", or what went wrong; "Loading…" while it is on its way. */
function namesView(answer: FileAnswer | null): FilesView {
  if (answer === null) return { kind: 'note', text: FILE_NOTES.loading, error: false };
  if ('error' in answer) return { kind: 'note', text: answer.error, error: true };
  return answer.names.length === 0 ? { kind: 'note', text: FILE_NOTES.empty, error: false } : { kind: 'names', names: answer.names };
}

/** What one file shows: a note, or its text (Markdown for a `.md` file, monospace for the others) with the note that it was cut. */
type FileView = { kind: 'note'; text: string; error: boolean } | { kind: 'text'; text: string; markdown: boolean; cut: string | null };

function fileView(name: string, answer: FileAnswer | null, missing: string = FILE_NOTES.missing): FileView {
  if (answer === null) return { kind: 'note', text: FILE_NOTES.loading, error: false };
  if ('error' in answer) return { kind: 'note', text: answer.error, error: true };
  if (answer.text === null) return { kind: 'note', text: missing, error: false };
  return { kind: 'text', text: answer.text, markdown: name.endsWith('.md'), cut: answer.truncated ? FILE_NOTES.cut : null };
}

export type { RunRow, DetailButton, JobDetail, FilesView, FileView };
export { runRows, takesMessages, detailOf, detailRequest, namesView, fileView };
