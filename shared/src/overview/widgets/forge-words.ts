// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// forge-words.ts — what the widgets of GitHub and GitLab have in common: rows out of the parts of a source, and what a row
// has to say of where it is from.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { partsSummary } from '../repo-parts';
import type { RepoPart, SourceName } from '../sources';
import type { ForgeService } from '../sources-forge';
import type { IconName, Row, WidgetView } from '../types';
import { noneOr } from './git-words';

/**
 * What the rows of a project need to say, and those of another do not: which repository, and which service. It depends on
 * the repositories it has, and not on which of them have something now.
 */
interface Told {
  repository: boolean;
  service: boolean;
}

const isMoreThanOne = (values: readonly (string | null)[]): boolean => new Set(values.filter(Boolean)).size > 1;

const toldOf = (parts: readonly RepoPart<unknown>[]): Told => ({ repository: isMoreThanOne(parts.map(({ repoPath }) => repoPath)), service: isMoreThanOne(parts.map(({ service }) => service)) });

/** The mark of the service where a project has both, else the figure of the thing. */
const iconOf = (service: ForgeService, told: Told, icon: IconName): IconName => (told.service ? service : icon);

/** “main · Fix the login”, of what there is to say. */
const joined = (parts: readonly (string | null | false)[]): string => parts.filter(Boolean).join(' · ');

/** The time in a text of a service, as a number to put things in order; 0 for one that is missing. */
const timeIn = (text: string | null): number => (text ? Date.parse(text) || 0 : 0);

interface ListOf<T> {
  parts: readonly RepoPart<T>[];
  source: SourceName;
  /** “4 open”. */
  noun: string;
  /** What to say when there is nothing, and everything could be read. */
  none: string;
  order: (a: T, b: T) => number;
  row: (item: T, part: RepoPart<T>, told: Told) => Row;
}

/** What else there is to say of it goes under it, where every row stays in sight. */
const underneath = (row: Row): Row => (row.detail ? { ...row, lines: 1 } : row);

/** The items of all the parts, in one order. What could not be read may well have some: “none” would be a guess. */
function rowsView<T>({ parts, source, noun, none, order, row }: ListOf<T>): WidgetView {
  const { trouble, ...summary } = partsSummary(parts, source, noun);
  const all = parts.flatMap((part) => part.items.map((item) => ({ item, part })));
  if (!all.length) return noneOr(none, trouble);
  all.sort((a, b) => order(a.item, b.item));
  const told = toldOf(parts);
  return { state: 'ready', body: { kind: 'rows', rows: all.map(({ item, part }) => underneath(row(item, part, told))) }, ...summary, ...(trouble && { trouble }) };
}

export type { Told };
export { iconOf, joined, rowsView, timeIn, toldOf, underneath };
