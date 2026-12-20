// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { busyKeys, mergeHint } from '@axiboard/shared/factory-board-model';
import { LEVEL_LABELS, STAGE_LABELS } from '@axiboard/shared/factory-labels';
import {
  DEFAULT_FOLDER, EMPTY, JOB_TITLE, LOADING, NO_MATCH, OUTSIDE_AUTHOR, canTrust, fromOutside, inOrder, issueMeta, labeledByText, levelsUpTo, matching, orderedKeys, sourceOf,
  untrustedLabeler, type Lists, type Loaded,
} from '@axiboard/shared/factory-queue-lists';
import type { FactoryLevel, FactorySource, FactoryStage } from '@axiboard/shared/factory-types';
import type { FactoryLevelDto, FactoryRemoteAction, FactoryStateDto, FactoryWorkItemDto } from '@axiboard/shared/remote/dto-factory';

// "Run the queue" and "Run one item…" as the picker's sheet draws them: the rows of each tab, what is picked and in which order,
// the levels a run may have, and the request that sends it. The words and the rules are the desktop's dialog's
// (@axiboard/shared/factory-queue-lists). Pure: components/factory/FactoryQueueSheet.tsx draws it.

/** The work items of the three sources as the sheet holds them. */
export type WorkLists = Lists<FactoryWorkItemDto>;

/** What a query of work items says, as the rows read it. */
export function loadedOf(query: { data: FactoryWorkItemDto[] | undefined; error: Error | null }): Loaded<FactoryWorkItemDto> {
  if (query.error) return { status: 'error', error: query.error.message };
  return query.data ? { status: 'ready', items: query.data } : { status: 'loading' };
}

/** The keys that start picked: what is marked, once its list is read (a mark of an item that is gone has no row, so it is not run). */
export function startPicked(state: Pick<FactoryStateDto, 'marks'>): Set<string> {
  return new Set(state.marks ?? []);
}

/** The sources whose lists the marks live in: they are read at once, so only the marks that still have an item count. */
export function sourcesOfMarks(marks: readonly string[]): FactorySource[] {
  return [...new Set(marks.flatMap((key) => sourceOf(key) ?? []))];
}

/** A row of a tab: one work item. */
export type QueueRow = {
  key: string;
  title: string;
  checked: boolean;
  /** The stage of the job this item already has, when that job is not over: the row cannot be picked. */
  jobStage: string | null;
  jobTitle: string;
  /** For an issue: its number and author. */
  meta: string | null;
  /** The words under the title that warn: an author from outside, who labeled it. */
  warnings: string[];
  /** The bot whose label can be trusted, with the button's words. */
  trust: string | null;
};

/** What a tab shows: a note (loading, failed, empty, nothing matches) or its rows. */
export type QueueBody = { kind: 'note'; text: string; error: boolean; retry: boolean } | { kind: 'rows'; rows: QueueRow[] };

function rowOf(item: FactoryWorkItemDto, picked: ReadonlySet<string>, busy: ReadonlyMap<string, FactoryStage>): QueueRow {
  const labeler = untrustedLabeler(item);
  const stage = busy.get(item.key);
  const issue = item.source === 'issue';
  return {
    key: item.key,
    title: item.title,
    checked: picked.has(item.key),
    jobStage: stage === undefined ? null : STAGE_LABELS[stage],
    jobTitle: JOB_TITLE,
    meta: issue ? issueMeta(item) : null,
    warnings: [...(issue && fromOutside(item) ? [OUTSIDE_AUTHOR] : []), ...(labeler === null ? [] : [labeledByText(labeler)])],
    trust: labeler !== null && canTrust(labeler) ? labeler : null,
  };
}

export function bodyOf(source: FactorySource, loaded: Loaded<FactoryWorkItemDto> | undefined, filter: string, picked: ReadonlySet<string>, jobs: FactoryStateDto['jobs']): QueueBody {
  if (!loaded || loaded.status === 'loading') return { kind: 'note', text: LOADING, error: false, retry: false };
  if (loaded.status === 'error') return { kind: 'note', text: loaded.error, error: true, retry: true };
  if (loaded.items.length === 0) return { kind: 'note', text: EMPTY[source], error: false, retry: false };
  const items = matching(loaded.items, filter);
  if (items.length === 0) return { kind: 'note', text: NO_MATCH, error: false, retry: false };
  const busy = busyKeys(jobs);
  return { kind: 'rows', rows: items.map((item) => rowOf(item, picked, busy)) };
}

/** The keys a run takes, in the order they run: the picked ones that have an item and no job yet; one only for "Run one item". */
export function runKeys(lists: WorkLists, picked: ReadonlySet<string>, order: readonly string[], jobs: FactoryStateDto['jobs'], one: boolean): string[] {
  const busy = busyKeys(jobs);
  const keys = inOrder(orderedKeys(lists, picked), order).filter((key) => !busy.has(key));
  return one ? keys.slice(0, 1) : keys;
}

/** A level a run may be given: its words, and why it cannot be chosen yet (merging alone waits for ten merged jobs). */
export type LevelChoice = { key: FactoryLevel; label: string; disabled: boolean };

export function levelChoices(projectLevel: FactoryLevelDto, mergedCount: number | undefined): { choices: LevelChoice[]; lock: string | null } {
  const lock = projectLevel === 'merge' ? mergeHint(mergedCount ?? 0) : null;
  return { choices: levelsUpTo(projectLevel).map((key) => ({ key, label: LEVEL_LABELS[key], disabled: lock !== null && key === 'merge' })), lock };
}

/** The request that runs the keys: at the level chosen, and in the folder chosen unless it is the default one. */
export function enqueueRequest(keys: readonly string[], level: FactoryLevel, folder: string): FactoryRemoteAction {
  return folder === '' ? { op: 'enqueue', keys: [...keys], level } : { op: 'enqueue', keys: [...keys], level, folder };
}

/** The folders a run may be sent to: the default one first. */
export function folderChoices(folders: FactoryStateDto['folders']): { key: string; label: string }[] {
  return [{ key: '', label: DEFAULT_FOLDER }, ...(folders ?? []).map((folder) => ({ key: folder.path, label: folder.path }))];
}

/** The request that trusts a bot's label. */
export const trustRequest = (login: string): FactoryRemoteAction => ({ op: 'trust-bot', login });
