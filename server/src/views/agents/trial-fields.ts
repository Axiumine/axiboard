// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The case of a trial as the fields of a form, and what the form holds as the case to save. Each line of what must be
// true has a place of its own; the one after the last adds a line, and "not checked" takes one away.
import { TRIAL_EXPECTATIONS_MAX, TRIAL_MINUTES_DEFAULT, type TrialCaseDraft, type TrialExpectation } from '@axiboard/shared/agent-trials';
import { CHECK_KINDS, TRIAL_WORDS, checkKindOf } from '@axiboard/shared/agents-away-trials';
import type { Choice } from '../../ui/contract';
import { plainText, type Field, type FormValues } from '../../ui/kit';
import { editableText } from '../../ui/plain-text';

export interface TrialSources {
  readonly projects: readonly Choice[];
  /** The repositories of the project picked; none until they are read. */
  readonly folders: readonly string[];
  /** The agents that may judge a case. */
  readonly reviewers: readonly Choice[];
}

const textOf = (values: FormValues, id: string, otherwise: string): string => {
  const value = values[id];
  return typeof value === 'string' ? value : otherwise;
};

export const projectOfForm = (start: TrialCaseDraft, values: FormValues): string => textOf(values, 'project', start.projectId);

const kindAt = (start: TrialCaseDraft, values: FormValues, at: number): string => textOf(values, `e${at}:kind`, start.expectations[at]?.kind ?? '');

/** The lines in use and one more, which is empty. */
function slots(start: TrialCaseDraft, values: FormValues): number[] {
  const all = Array.from({ length: TRIAL_EXPECTATIONS_MAX }, (_, at) => at);
  const last = all.findLastIndex((at) => kindAt(start, values, at) !== '');
  return all.slice(0, last + 2);
}

const text = (id: string, label: string, value: string, placeholder = ''): Field => ({ kind: 'text', id, label, value: editableText(value), placeholder });

/** What the saved line holds, when it is of the kind the form shows. */
function commandFields(at: number, saved: TrialExpectation | undefined): Field[] {
  const line = saved?.kind === 'command' ? saved : { command: '', minutes: TRIAL_MINUTES_DEFAULT };
  return [text(`e${at}:command`, TRIAL_WORDS.command, line.command, TRIAL_WORDS.commandPlaceholder), text(`e${at}:minutes`, `${TRIAL_WORDS.atMost} (${TRIAL_WORDS.minutes})`, String(line.minutes))];
}

function textFields(at: number, saved: TrialExpectation | undefined): Field[] {
  const line = saved?.kind === 'present' || saved?.kind === 'absent' ? saved : { text: '', file: '' };
  return [text(`e${at}:text`, TRIAL_WORDS.text, line.text, TRIAL_WORDS.textPlaceholder), text(`e${at}:file`, TRIAL_WORDS.file, line.file, TRIAL_WORDS.filePlaceholder)];
}

function reviewFields(at: number, saved: TrialExpectation | undefined, reviewers: readonly Choice[]): Field[] {
  const line = saved?.kind === 'review' ? saved : { criteria: '', reviewerId: '' };
  const judge: Field = { kind: 'choice', id: `e${at}:reviewer`, label: TRIAL_WORDS.judgedBy, value: line.reviewerId, choices: [{ id: '', title: TRIAL_WORDS.ownCli }, ...reviewers] };
  return [text(`e${at}:criteria`, TRIAL_WORDS.criteria, line.criteria), judge];
}

function lineFields(at: number, { start, values }: { start: TrialCaseDraft; values: FormValues }, reviewers: readonly Choice[]): Field[] {
  const kind = kindAt(start, values, at);
  const label = kind ? `${TRIAL_WORDS.atTheEnd}, ${at + 1}: ${TRIAL_WORDS.whatIsChecked.toLowerCase()}` : TRIAL_WORDS.addCheck;
  const choices = [{ id: '', title: 'Not checked' }, ...CHECK_KINDS.map(({ value, label: title }) => ({ id: value, title }))];
  const pick: Field = { kind: 'choice', id: `e${at}:kind`, label, value: start.expectations[at]?.kind ?? '', choices };
  const saved = start.expectations[at];
  if (!kind) return [pick];
  if (kind === 'command') return [pick, ...commandFields(at, saved)];
  return [pick, ...(kind === 'review' ? reviewFields(at, saved, reviewers) : textFields(at, saved))];
}

/** Each project has a field of its own for its repository: what was picked in one is not another's. */
function folderField(start: TrialCaseDraft, project: string, folders: readonly string[]): Field {
  const value = project === start.projectId && folders.includes(start.folder) ? start.folder : (folders[0] ?? '');
  return { kind: 'choice', id: `folder:${project}`, label: TRIAL_WORDS.repository, value, choices: folders.map((folder) => ({ id: folder, title: plainText(folder) })) };
}

export function trialFields(start: TrialCaseDraft, values: FormValues, { projects, folders, reviewers }: TrialSources): Field[] {
  const project = projectOfForm(start, values);
  return [
    text('name', TRIAL_WORDS.name, start.name),
    { kind: 'text', id: 'request', label: TRIAL_WORDS.request, value: editableText(start.request), multiline: true, placeholder: TRIAL_WORDS.requestPlaceholder },
    { kind: 'choice', id: 'project', label: TRIAL_WORDS.project, value: start.projectId, choices: [{ id: '', title: TRIAL_WORDS.pickProject }, ...projects] },
    folderField(start, project, folders),
    text('commit', TRIAL_WORDS.commit, start.commit),
    ...slots(start, values).flatMap((at) => lineFields(at, { start, values }, reviewers)),
  ];
}

function expectationOf(values: FormValues, at: number): TrialExpectation {
  const of = (name: string): string => textOf(values, `e${at}:${name}`, '');
  const kind = checkKindOf(of('kind'));
  if (kind === 'command') return { kind, command: of('command'), minutes: Number(of('minutes')) };
  if (kind === 'review') return { kind, criteria: of('criteria'), reviewerId: of('reviewer') };
  return { kind, text: of('text'), file: of('file') };
}

/** `values` holds every field shown (Form gives them all). The computer checks each one. */
export function draftOfCase(id: string | undefined, values: FormValues): TrialCaseDraft {
  const of = (name: string): string => textOf(values, name, '');
  const lines = Array.from({ length: TRIAL_EXPECTATIONS_MAX }, (_, at) => at).filter((at) => textOf(values, `e${at}:kind`, '') !== '');
  const projectId = of('project');
  return { ...(id ? { id } : {}), name: of('name'), request: of('request'), projectId, folder: of(`folder:${projectId}`), commit: of('commit'), expectations: lines.map((at) => expectationOf(values, at)) };
}
