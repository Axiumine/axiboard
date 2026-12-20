// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { issueKeyOf, markChipTitle, markTitle, openJobOf, stageLabelOf } from '@axiboard/shared/factory-board-model';
import type { FactoryJobDto, FactoryLevelDto, FactoryRemoteAction, FactoryStateDto } from '@axiboard/shared/remote/dto-factory';

// What a row of the plan, of the todos or of the issues needs of the project's factory: whether it is on, which items are marked,
// which have a job, and the requests that mark an item or build it. Read from the state the Factory tab reads (get-factory-state),
// so a row asks for nothing of its own. Pure: the rows (components/factory/FactoryMark.tsx) only draw it.

/** The factory of a project as a row reads it. */
export type FactoryMarks = {
  enabled: boolean;
  /** Work item keys marked for the factory. */
  marks: ReadonlySet<string>;
  jobs: readonly FactoryJobDto[];
  /** The folder whose repository the factory reads its issues from. */
  defaultFolder: string | null;
  /** How far a run goes: the project's level. */
  level: FactoryLevelDto;
};

/** The factory as the rows read it, or null while the state is not there or the computer is older than the marks (its state has none). */
export function marksOf(state: FactoryStateDto | undefined): FactoryMarks | null {
  if (!state || state.marks === undefined) return null;
  return { enabled: state.enabled, marks: new Set(state.marks), jobs: state.jobs, defaultFolder: state.defaultFolder ?? null, level: state.level };
}

/** The key of a plan entry or a todo: `plan:<id>`, `todo:<id>`; none for a row with no id (a plan still in its files). */
export function itemKeyOf(source: 'plan' | 'todo', id: string | undefined): string | null {
  return id === undefined ? null : `${source}:${id}`;
}

/** What a row draws: the stage of the job that works on the item, or the mark (on or off). Nothing when the factory is off. */
export type MarkView =
  | { kind: 'chip'; text: string; title: string }
  | { kind: 'mark'; key: string; on: boolean; title: string; request: FactoryRemoteAction };

export function markView(factory: FactoryMarks | null, key: string | null): MarkView | null {
  if (!factory?.enabled || key === null) return null;
  const job = openJobOf(factory.jobs, key);
  if (job) return { kind: 'chip', text: stageLabelOf(job), title: markChipTitle(stageLabelOf(job)) };
  const on = factory.marks.has(key);
  return { kind: 'mark', key, on, title: markTitle(on), request: { op: 'mark', key, on: !on } };
}

/** The key "Build with the factory" builds, or null when the factory is off or a job already works on the item. */
export function buildKeyOf(factory: FactoryMarks | null, key: string | null): string | null {
  if (!factory?.enabled || key === null || openJobOf(factory.jobs, key)) return null;
  return key;
}

/** The key of a GitHub issue the factory could build from the repository (the project's default folder), or null. */
export function issueBuildKey(factory: FactoryMarks | null, repoPath: string, number: number): string | null {
  return issueKeyOf(factory && { enabled: factory.enabled, defaultFolder: factory.defaultFolder, jobs: factory.jobs }, repoPath, number);
}

/** Build one item now, as far as the project's level goes: what "Build with the factory" sends. */
export function buildRequest(key: string, factory: FactoryMarks): FactoryRemoteAction {
  return { op: 'enqueue', keys: [key], level: factory.level };
}

/** The label of the row that builds an item. */
export const BUILD_LABEL = 'Build with the factory';
