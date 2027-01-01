// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job's page as the rows of one log: its annotations, then its steps, each over its own log.
import { formatDuration, runDuration } from '@axiboard/shared/actions-model';
import type { Annotation, Job, Step } from '@axiboard/shared/remote/dto-actions';
import type { Fold, LogRow } from '../forges/log-model';
import { joined } from '../forges/text';
import { stateOf } from './actions-data';

export const CUT = 'Only the end of the log is shown.';

/** What was read of a step's log: its lines, or why there are none. */
export type StepLog = { readonly rows: readonly LogRow[]; readonly cut: boolean } | { readonly note: string };

export const stepId = (number: number): string => `s${number}`;

/** A step starts open when `auto` has it; folded, its log is not searched. */
export const stepFold = (auto: ReadonlySet<number>, number: number): Fold => ({ folded: !auto.has(number), sealed: true });

export const spentOn = (item: { status: string | null; startedAt: string | null; completedAt: string | null }): string => formatDuration(runDuration({ startedAt: item.startedAt, status: item.status, updatedAt: item.completedAt }, Date.now(), [item]));

/** Why a step has no log to read yet, or null. */
function stepWait(step: Step): string | null {
  if (step.status === 'completed') return null;
  return step.status === 'in_progress' ? 'This step is running. GitHub gives its log once it has finished.' : 'This step has not started yet.';
}

function annotationRows(annotations: readonly Annotation[]): LogRow[] {
  if (!annotations.length) return [];
  const head: LogRow = { id: 'notes', text: `Annotations ${annotations.length}`, under: [], fold: { folded: false, sealed: true } };
  const lines = annotations.flatMap((one, at) => {
    const tone = one.level === 'failure' ? ('danger' as const) : ('warning' as const);
    return `${one.level}: ${one.message}`.split('\n').map((text, line) => ({ id: `note:${at}:${line}`, text, under: ['notes'], tone }));
  });
  return [head, ...lines];
}

/** What is under a step's name: its log, or why there is none. */
function bodyRows(step: Step, log: StepLog | undefined): readonly LogRow[] {
  const under = [stepId(step.number)];
  const said = (part: string, text: string): LogRow => ({ id: `${stepId(step.number)}:${part}`, text, under, tone: 'muted' });
  const wait = stepWait(step);
  if (wait) return [said('wait', wait)];
  if (!log) return [said('read', 'Reading the log…')];
  if ('note' in log) return [said('note', log.note)];
  return log.cut ? [said('cut', CUT), ...log.rows] : log.rows;
}

interface Steps {
  readonly auto: ReadonlySet<number>;
  readonly logs: ReadonlyMap<number, StepLog>;
}

function stepRows(step: Step, { auto, logs }: Steps): LogRow[] {
  const { mark, tone, label } = stateOf(step);
  const head: LogRow = {
    id: stepId(step.number),
    text: `${step.number}. ${step.name}`,
    under: [],
    fold: stepFold(auto, step.number),
    mark: `${mark} `,
    tone,
    detail: joined(label, spentOn(step)),
  };
  return [head, ...bodyRows(step, logs.get(step.number))];
}

export function jobRows(job: Job, annotations: readonly Annotation[], steps: Steps): LogRow[] {
  return [...annotationRows(annotations), ...job.steps.flatMap((step) => stepRows(step, steps))];
}
