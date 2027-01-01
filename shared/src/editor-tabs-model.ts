// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rules of the bar of open files (editor tabs), the same on the desktop and in the terminal: which tabs a close takes,
// where a pinned one goes, what each tab says, and the places Go Back steps through. No DOM, no Node.

/** A file of the bar, for the labels: its path and the name of its project. */
interface EditorLabelFile {
  /** As the host handed it over: written as String() writes it. */
  filePath: unknown;
  project?: string;
}

/**
 * The tabs a close action of a tab's menu closes, in the bar's order. `tabs`
 * are the bar's ({ pinned }), `target` the one clicked. Only 'close' and 'all'
 * take a pinned tab.
 */
function editorTabsToClose<T extends { pinned?: boolean }>(tabs: readonly T[], action: string, target: T, isDirty: (tab: T) => boolean = () => false): T[] {
  const at = tabs.indexOf(target);
  if (action === 'all') return [...tabs];
  if (action === 'saved') return tabs.filter((tab) => !tab.pinned && !isDirty(tab));
  if (at < 0) return [];
  if (action === 'close') return [target];
  if (action === 'others') return tabs.filter((tab) => tab !== target && !tab.pinned);
  if (action === 'right') return tabs.slice(at + 1).filter((tab) => !tab.pinned);
  return [];
}

/** The bar with the pinned tabs first, each of the two groups in its order. */
function editorPinnedFirst<T extends { pinned?: boolean }>(tabs: readonly T[]): T[] {
  return [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)];
}

/** The bar once `tab` is pinned or unpinned: it moves to where the pinned tabs end. */
function editorTabsAfterPin<T extends { pinned?: boolean }>(tabs: readonly T[], tab: T, pinned: unknown): T[] {
  const others = tabs.filter((other) => other !== tab);
  const end = others.filter((other) => other.pinned).length;
  tab.pinned = !!pinned;
  others.splice(end, 0, tab);
  return others;
}

interface Labelled {
  readonly parts: readonly string[];
  readonly project: string;
  readonly name: string;
}

function labelled({ filePath, project }: EditorLabelFile): Labelled {
  const parts = String(filePath).split(/[\\/]/).filter(Boolean);
  return { parts, project: project || '', name: parts.at(-1) || String(filePath) };
}

/** The shortest end of the path that no other path of `among` ends with. */
function ending(own: Labelled, among: readonly Labelled[]): string {
  for (let n = 1; n < own.parts.length; n++) {
    const tail = own.parts.slice(-n).join('/');
    if (among.every((other) => other === own || other.parts.slice(-n).join('/') !== tail)) return tail;
  }
  return own.parts.join('/') || own.name;
}

const withProject = (item: Labelled, rest: string): string => (item.project ? `${item.project} · ${rest}` : rest);

/** What the files of one name say. */
function groupLabels(group: readonly Labelled[]): (readonly [Labelled, string])[] {
  if (new Set(group.map((item) => item.project)).size < 2) return group.map((item) => [item, ending(item, group)] as const);
  const inProject = (item: Labelled): Labelled[] => group.filter((other) => other.project === item.project);
  const said = group.map((item) => [item, item.project ? withProject(item, ending(item, inProject(item))) : ending(item, group)] as const);
  // Two projects of one name: the folders tell their files apart.
  return said.map(([item, label]) => [item, said.filter(([, other]) => other === label).length > 1 ? withProject(item, ending(item, group)) : label] as const);
}

/**
 * What each open file's tab says, in the order given ({ filePath, project }).
 * A name only one file has is enough. Files of one name get the folders before
 * it, back to where their paths differ. When they belong to different
 * projects, the project's name comes first, and folders only tell apart the
 * files one project has more than once.
 */
function editorTabLabels(files: readonly EditorLabelFile[]): string[] {
  const all = files.map(labelled);
  const byName = new Map<string, Labelled[]>();
  for (const item of all) byName.set(item.name, [...(byName.get(item.name) ?? []), item]);
  const labels = new Map([...byName.values()].flatMap(groupLabels));
  return all.map((item) => String(labels.get(item)));
}

/** How many places Go Back keeps. */
const MAX_BACK = 50;

/** Before a jump: `here` goes on the Back list, and Forward is forgotten. */
function rememberPlace<P extends { filePath: string; line?: number | undefined }>({ back, forward }: { back: P[]; forward: P[] }, here: P | null): void {
  if (!here) return;
  const last = back.at(-1);
  if (last?.filePath !== here.filePath || last.line !== here.line) back.push(here);
  if (back.length > MAX_BACK) back.shift();
  forward.length = 0;
}

export { editorTabsToClose, editorPinnedFirst, editorTabsAfterPin, editorTabLabels, rememberPlace };
