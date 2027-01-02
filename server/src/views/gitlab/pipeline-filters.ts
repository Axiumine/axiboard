// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filters of the pipelines' list: status, source, branch or tag and user, as the desktop has them.
import { PIPELINE_SOURCES, PIPELINE_STATUSES, sourceWords, statusWords } from '@axiboard/shared/gitlab-ci-model';
import type { Choice, Dialogs } from '../../ui/contract';
import { menu } from '../forges/dialogs';
import { joined } from '../forges/text';

export interface PipelineFilters {
  readonly status: string;
  readonly source: string;
  readonly ref: string;
  readonly username: string;
}

export const NO_FILTERS: PipelineFilters = { status: '', source: '', ref: '', username: '' };

/** The filters that are set, as the method takes them. */
export const filterParams = (filters: PipelineFilters): Partial<PipelineFilters> => Object.fromEntries(Object.entries<string>({ ...filters }).filter(([, value]) => value));

/** What the list is filtered by, for the line over it; '' for nothing. */
export function filterText({ status, source, ref, username }: PipelineFilters): string {
  return joined(status && `status: ${statusWords(status)}`, source && `source: ${sourceWords(source)}`, ref && `branch or tag: ${ref}`, username && `user: ${username}`);
}

type Change = (filters: PipelineFilters) => void;

interface Filtering {
  readonly dialogs: Dialogs;
  readonly filters: PipelineFilters;
  readonly change: Change;
}

async function pickOne({ dialogs, filters, change }: Filtering, key: 'status' | 'source', choices: readonly Choice[]): Promise<void> {
  const title = key === 'status' ? 'Status' : 'Source';
  const chosen = await dialogs.pick({ title, choices, initial: filters[key] });
  if (chosen !== null) change({ ...filters, [key]: chosen });
}

async function writeOne({ dialogs, filters, change }: Filtering, key: 'ref' | 'username', title: string): Promise<void> {
  const label = key === 'ref' ? 'A branch or tag, such as main; empty: all' : 'A GitLab username; empty: everyone';
  const text = await dialogs.prompt({ title, label, verb: 'filter', initial: filters[key] });
  if (text !== null) change({ ...filters, [key]: text.trim() });
}

export function pickPipelineFilter(filtering: Filtering): Promise<void> {
  const { dialogs, filters, change } = filtering;
  const statuses = [{ id: '', title: 'Any status' }, ...PIPELINE_STATUSES.map((value) => ({ id: value, title: statusWords(value) }))];
  const sources = [{ id: '', title: 'Any source' }, ...PIPELINE_SOURCES.map((value) => ({ id: value, title: sourceWords(value) }))];
  return menu(dialogs, 'Filter pipelines', [
    { title: 'Status', detail: filters.status && statusWords(filters.status), run: () => pickOne(filtering, 'status', statuses) },
    { title: 'Source', detail: filters.source && sourceWords(filters.source), run: () => pickOne(filtering, 'source', sources) },
    { title: 'Branch or tag', detail: filters.ref, run: () => writeOne(filtering, 'ref', 'Branch or tag') },
    { title: 'Username', detail: filters.username, run: () => writeOne(filtering, 'username', 'Username') },
    !!filterText(filters) && { title: 'Clear filters', run: () => change(NO_FILTERS) },
  ]);
}
