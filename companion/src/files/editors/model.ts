// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files open in a project's Files tab where there is room for more than one: a strip of tabs, and a second one at its side.

/** A file of one of the project's folders. `line` is where it opens, or is asked to go. */
export type OpenTab = { root: string; path: string; line?: number };
export type Group = { tabs: readonly OpenTab[]; active: string | null };
/** One or two groups; `front` is the one a file opens in. */
export type Editors = { groups: readonly Group[]; front: number };

const EMPTY: Group = { tabs: [], active: null };
export const NO_EDITORS: Editors = { groups: [EMPTY], front: 0 };
/** More than anybody keeps in sight; the oldest ones go, those on screen stay. */
const MOST_TABS = 30;

export const tabId = ({ root, path }: Pick<OpenTab, 'root' | 'path'>): string => `${root}\n${path}`;
export const activeTab = ({ groups, front }: Editors): OpenTab | null => tabOf(groups[front]);
const tabOf = (group: Group | undefined): OpenTab | null => group?.tabs.find((tab) => tabId(tab) === group.active) ?? null;

/** With the group at `at` changed; a side left with no file goes, and the other has the room. */
function withGroup(editors: Editors, at: number, group: Group): Editors {
  const groups = editors.groups.map((each, i) => (i === at ? group : each));
  const kept = groups.filter(({ tabs }) => tabs.length > 0);
  if (kept.length === groups.length) return { ...editors, groups };
  return { groups: kept.length ? kept : [EMPTY], front: 0 };
}

function added(group: Group, tab: OpenTab): Group {
  const id = tabId(tab);
  const at = group.tabs.findIndex((each) => tabId(each) === id);
  const tabs = at < 0 ? [...group.tabs, tab] : group.tabs.map((each, i) => (i === at ? { ...each, line: tab.line } : each));
  const isOver = tabs.length > MOST_TABS;
  return { tabs: isOver ? tabs.slice(tabs.length - MOST_TABS) : tabs, active: id };
}

/** The file shown in the front group, in its own tab. */
export const openTab = (editors: Editors, tab: OpenTab): Editors => withGroup(editors, editors.front, added(editors.groups[editors.front] ?? EMPTY, tab));

/** The file shown at the side, which comes to the front: in a second group, or in the other one. It stays where it was too. */
export function openToSide(editors: Editors, tab: OpenTab, from: number = editors.front): Editors {
  if (editors.groups.length < 2) return { groups: [...editors.groups, added(EMPTY, tab)], front: 1 };
  const side = from === 0 ? 1 : 0;
  return { ...withGroup(editors, side, added(editors.groups[side]!, tab)), front: side };
}

export const activate = (editors: Editors, at: number, id: string): Editors => ({ ...withGroup(editors, at, { ...editors.groups[at]!, active: id }), front: at });

/** Without the tabs of group `at` that `goes` says; the one shown then is the next one, or the last. */
export function closeTabs(editors: Editors, at: number, goes: (tab: OpenTab) => boolean): Editors {
  const group = editors.groups[at];
  if (!group) return editors;
  const tabs = group.tabs.filter((tab) => !goes(tab));
  const shown = group.tabs.findIndex((tab) => tabId(tab) === group.active);
  const isShown = tabs.some((tab) => tabId(tab) === group.active);
  const next = group.tabs.slice(shown).find((tab) => !goes(tab)) ?? tabs.at(-1);
  return withGroup(editors, at, { tabs, active: isShown ? group.active : next ? tabId(next) : null });
}

/** The tabs the items of a tab's menu close. */
export const closing = {
  this: (id: string) => (tab: OpenTab) => tabId(tab) === id,
  others: (id: string) => (tab: OpenTab) => tabId(tab) !== id,
  right: (id: string, group: Group) => {
    const at = group.tabs.findIndex((tab) => tabId(tab) === id);
    return (tab: OpenTab) => group.tabs.indexOf(tab) > at;
  },
  all: () => () => true,
};

const isUnder = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`);

/** In every group, without the files that are gone: `path`, or what was in it. */
export const closeUnder = (editors: Editors, root: string, path: string): Editors => editors.groups.reduceRight((now, _group, at) => closeTabs(now, at, (tab) => tab.root === root && isUnder(tab.path, path)), editors);

/** A file or a folder has another name: the tabs follow it. */
export function renamed(editors: Editors, root: string, from: string, to: string): Editors {
  const moved = (tab: OpenTab): OpenTab => (tab.root === root && isUnder(tab.path, from) ? { ...tab, path: to + tab.path.slice(from.length) } : tab);
  return {
    ...editors,
    groups: editors.groups.map(({ tabs, active }) => {
      const shown = tabs.find((tab) => tabId(tab) === active);
      return { tabs: tabs.map(moved), active: shown ? tabId(moved(shown)) : active };
    }),
  };
}

/** Both sides as one strip, for an area with no room for two: a file open in both is there once. */
export function asOne({ groups, front }: Editors): Editors {
  const tabs = groups.flatMap((group) => group.tabs).filter((tab, i, all) => all.findIndex((each) => tabId(each) === tabId(tab)) === i);
  return { groups: [{ tabs, active: groups[front]?.active ?? null }], front: 0 };
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** What was kept from the last run, without what is not one and the folders the project no longer has. */
export function readEditors(saved: unknown, roots: readonly string[]): Editors {
  const { groups, front } = (saved && typeof saved === 'object' ? saved : {}) as { groups?: unknown; front?: unknown };
  const read = (Array.isArray(groups) ? groups : []).slice(0, 2).flatMap((group: { tabs?: unknown; active?: unknown } | null) => {
    const tabs = (Array.isArray(group?.tabs) ? group.tabs : []).filter((tab) => isText(tab?.root) && isText(tab?.path) && roots.includes(tab.root)).map(({ root, path }): OpenTab => ({ root, path }));
    const last = tabs.at(-1);
    return last ? [{ tabs, active: tabs.some((tab) => tabId(tab) === group?.active) ? (group?.active as string) : tabId(last) }] : [];
  });
  return read.length ? { groups: read, front: front === 1 && read.length === 2 ? 1 : 0 } : NO_EDITORS;
}
