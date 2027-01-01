// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One job as lines: where it is, what ran each stage, and how to merge a branch by hand.
import type { JobDetail } from '@axiboard/shared/factory-job-detail';
import type { DrawerAction } from '@axiboard/shared/factory-job-actions';
import { plainLines } from '../../ui/plain-text';
import type { Line } from '../../ui/styled-lines';

export function jobLines(detail: JobDetail, question: string | undefined): Line[] {
  const runs = detail.runs.map((run): Line => ({ text: `  ${run.stage.padEnd(8)} ${run.provider} ${run.model}  ${run.cost}  ${run.at ? new Date(run.at).toLocaleString('en-US') : ''}` }));
  return plainLines([
    { text: detail.title, strong: true },
    ...(detail.rejected ? [{ text: detail.rejected, tone: 'danger' as const }] : []),
    ...(question ? [{ text: question, tone: 'warning' as const }] : []),
    ...detail.facts.map((fact): Line => ({ text: `${fact.label.padEnd(12)} ${fact.value}` })),
    ...(detail.builtOn ? [{ text: detail.builtOn, tone: 'muted' as const }] : []),
    ...(detail.merge ? [{ text: detail.merge.text }, { text: `  ${detail.merge.command}`, tone: 'accent' as const }] : []),
    ...(runs.length ? [{ text: 'Runs', tone: 'accent' as const, strong: true }, ...runs] : []),
  ]);
}

/** The key of each button of a job's screen. */
export const ACTION_KEYS: Readonly<Record<DrawerAction, string>> = { stop: 'x', retry: 'r', feedback: 'f', reject: 'd' };
