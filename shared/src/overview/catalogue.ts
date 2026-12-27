// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// catalogue.ts — the widgets to choose from, by the tab they come from, and the search in them.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG, WIDGET_IDS, type WidgetId } from './catalog';
import type { CatalogEntry, ProjectTabKey } from './types';

interface CatalogueGroup {
  tab: ProjectTabKey;
  name: string;
  entries: readonly CatalogEntry<WidgetId>[];
}

/** The tabs in their order, by the names the apps give them; the widgets of the Overview itself are the project's. */
const TAB_NAMES: readonly (readonly [ProjectTabKey, string])[] = [
  ['overview', 'Project'],
  ['session', 'Sessions'],
  ['plan', 'Plan'],
  ['todos', 'Todos'],
  ['files', 'Files'],
  ['git', 'Git'],
  ['hg', 'Mercurial'],
  ['queue', 'Queue'],
  ['factory', 'Factory'],
  ['activity', 'Activity'],
  ['knowledge', 'Node Knowledge'],
  ['env', 'Preload'],
  ['settings', 'Settings'],
];

const GROUPS: readonly CatalogueGroup[] = TAB_NAMES.map(([tab, name]) => ({ tab, name, entries: WIDGET_IDS.map((id) => CATALOG[id]).filter((entry) => entry.tab === tab) }));

/** The widgets that have every word of `query` in their name, in what they show or in the name of their tab; of one tab, or with null of all. */
function findWidgets(query: string, tab: ProjectTabKey | null): readonly CatalogueGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = tab === null ? GROUPS : GROUPS.filter((group) => group.tab === tab);
  if (!words.length) return groups;
  return groups
    .map((group) => ({
      ...group,
      entries: group.entries.filter(({ title, about }) => {
        const text = `${title} ${about} ${group.name}`.toLowerCase();
        return words.every((word) => text.includes(word));
      }),
    }))
    .filter(({ entries }) => entries.length > 0);
}

export type { CatalogueGroup };
export { TAB_NAMES, findWidgets };
