// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sidebar's Files tab lists, and in which sections (files-view.ts
// draws them):
//   1. the pinned files of no project, in the order the user gave;
//   2. the pinned projects' groups, in the order the user gave;
//   3. the files opened by dropping them on the sidebar and those with a tab in
//      any editor of the app;
//   4. the agent files (CLAUDE.md, AGENTS.md, memory…), Global and by project,
//      as main.js get-memories finds them.
// A pinned file stays in the group of its project, ahead of the others, with
// every filter. The filter combo shows the opened files, the agent files or
// both. "All" lists every opened file under "Opened", with its project's name,
// next to the row its group has: the pinned ones first, in the order the user
// gave, then the others, by project then file name. "Opened files" groups them
// by the project they are in, pinned projects first; those of no project stay
// under "Opened". A search narrows every section.
// No DOM and no Node: the phone app builds its Files tab from it too (@axiboard/shared).

/** A file of a list: what main.js (get-memories, get-opened-files) returns, and what the rows add. */
export interface FileEntry {
  filePath: string;
  filename?: string;
  displayPath?: string;
  modified?: number | string | null;
  exists?: boolean;
  /** Not answering now, which is not to say it is gone (`exists` is false for both). */
  unreachable?: boolean;
  projectName?: string;
  [key: string]: unknown;
}

/** A group of the agent files (main.js get-memories). */
export interface AgentGroup {
  folder: string;
  projectPath?: string | null;
  shortName: string;
  files: FileEntry[];
}

export interface AgentFiles {
  global?: { files: FileEntry[] };
  projects?: AgentGroup[];
}

/** get-opened-files. */
export interface OpenedFiles {
  opened: FileEntry[];
  pinned: FileEntry[];
  pinnedProjects?: string[];
}

/** A project of the project tree, as the sections need it. */
export interface FilesProject {
  id: string | number;
  name: string;
  root: string;
  folders?: ({ path?: string } | null | undefined)[];
}

/** A file with a tab in an editor. */
export interface OpenFile {
  filePath: string;
  projectId?: string | number | null;
}

export interface FilesGroup {
  key: string;
  pinKey?: string;
  label: string;
  files: FileEntry[];
}

export interface FilesSections {
  pinned: FileEntry[];
  pinnedGroups: FilesGroup[];
  opened: FileEntry[];
  groups: FilesGroup[];
  filter: FilesFilter;
}

export type FilesFilter = 'all' | 'agents' | 'opened';

const FILES_FILTERS: readonly (readonly [FilesFilter, string])[] = [
  ['all', 'All files'],
  ['agents', 'Agent files'],
  ['opened', 'Opened files'],
];
const FILES_FILTER_KEY = 'files.filter';

function validFilesFilter(value: unknown): FilesFilter {
  return FILES_FILTERS.find(([key]) => key === value)?.[0] ?? 'all';
}

/** The project's folders that hold the file, the deepest first. */
function foldersAround(project: { root: string | null | undefined; folders?: ({ path?: string } | null | undefined)[] }, filePath: string): string[] {
  return [project.root, ...(project.folders || []).map(folder => folder && folder.path)]
    .filter((root): root is string => !!root && (filePath.startsWith(`${root}/`) || filePath.startsWith(`${root}\\`)))
    .sort((a, b) => b.length - a.length);
}

/**
 * The project a file is listed under: the one whose Files tab has it open,
 * else the one with the deepest folder around it; null for none.
 */
function projectOfFile(projects: FilesProject[], filePath: string, projectId?: string | number | null): FilesProject | null {
  const opened = projects.find(project => projectId != null && String(project.id) === String(projectId));
  if (opened) return opened;
  let found: FilesProject | null = null;
  let depth = 0;
  for (const project of projects) {
    const [root] = foldersAround(project, filePath);
    if (root && root.length > depth) { found = project; depth = root.length; }
  }
  return found;
}

/**
 * An open file that is in no list, as a row shows it: its folder from the
 * project's, with the attached folder's name for a file of one.
 */
function openFileEntry(filePath: string, project: FilesProject | null): FileEntry {
  const at = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  const folder = filePath.slice(0, Math.max(at, 0));
  const filename = filePath.slice(at + 1);
  const [root] = project ? foldersAround(project, filePath) : [];
  if (!project || !root) return { filePath, filename, displayPath: folder };
  const attached = root === project.root ? '' : root.split(/[\\/]/).filter(Boolean).pop();
  const inside = [attached, folder.slice(root.length + 1)].filter(Boolean).join('/');
  return { filePath, filename, displayPath: inside ? `${inside}/` : './' };
}

/** The deepest of the agent groups whose folder holds the file: { group, depth }. */
function agentGroupAround(agentProjects: AgentGroup[], filePath: string): { group: AgentGroup | null; depth: number } {
  let group: AgentGroup | null = null;
  let depth = 0;
  for (const project of agentProjects) {
    const [root] = foldersAround({ root: project.projectPath }, filePath);
    if (root && root.length > depth) { group = project; depth = root.length; }
  }
  return { group, depth };
}

// String(): a row that lacks a name sorts as localeCompare reads an argument that is none.
const byName = (a: string | undefined, b: string | undefined): number => String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true });

/** By project name, then file name; the files of no project last. */
function compareOpenRows(a: FileEntry, b: FileEntry): number {
  return (Number(!a.projectName) - Number(!b.projectName)) || byName(a.projectName, b.projectName)
    || byName(a.filename, b.filename) || byName(a.filePath, b.filePath);
}

/** Every agent file by path, the first place it is found winning. */
function agentFilesByPath(agents: AgentFiles | null | undefined): Map<string, FileEntry> {
  const byPath = new Map<string, FileEntry>();
  const add = (file: FileEntry | null | undefined): void => { if (file && file.filePath && !byPath.has(file.filePath)) byPath.set(file.filePath, file); };
  for (const file of (agents && agents.global && agents.global.files) || []) add(file);
  for (const project of (agents && agents.projects) || []) for (const file of project.files || []) add(file);
  return byPath;
}

export interface FilesSectionsInput {
  /** get-memories */
  agents?: AgentFiles | null;
  /** get-opened-files */
  opened?: OpenedFiles | null;
  /** 'all' | 'agents' | 'opened' */
  filter?: unknown;
  /** paths a search found, or null without a search */
  matchIds?: Set<string> | null;
  /** the files with a tab in an editor */
  open?: OpenFile[];
  /** the project tree's projects, in its order */
  projects?: FilesProject[];
  /** the search's words: an open file is also found by its path */
  query?: string;
}

interface Card {
  key: string;
  pinKey: string | null;
  label: string;
  pins: FileEntry[];
  files: FileEntry[];
}

/** The card of this key, made empty the first time it is asked for. */
function cardIn(cards: Map<string, Card>, { key, pinKey, label }: Pick<Card, 'key' | 'pinKey' | 'label'>): Card {
  const made = cards.get(key) ?? { key, pinKey, label, pins: [], files: [] };
  cards.set(key, made);
  return made;
}

/** The sections of the tab. */
function buildFilesSections({ agents, opened, filter, matchIds = null, open = [], projects = [], query = '' }: FilesSectionsInput = {}): FilesSections {
  const show = validFilesFilter(filter);
  const matches = (filePath: string): boolean => !matchIds || matchIds.has(filePath);
  const agentFiles = agentFilesByPath(agents);
  const globalFiles = (agents && agents.global && agents.global.files) || [];
  const agentProjects = (agents && agents.projects) || [];
  const openedFiles = new Map<string, FileEntry>(((opened && opened.opened) || []).map(file => [file.filePath, file]));
  const pinnedFiles = new Map<string, FileEntry>(((opened && opened.pinned) || [])
    .filter(file => file && file.filePath).map(file => [file.filePath, file]));
  const openFiles = new Map<string, OpenFile>(open.map(file => [file.filePath, file]));
  // The search index has no open file as such: its path is looked at too.
  const words = query.trim().toLowerCase();
  const matchesListed = (filePath: string): boolean => matches(filePath)
    || (!!words && openFiles.has(filePath) && filePath.toLowerCase().includes(words));
  const projectFor = (filePath: string): FilesProject | null => projectOfFile(projects, filePath, openFiles.get(filePath)?.projectId);
  // A pinned file open somewhere keeps what is known of it (found or not, when changed).
  const entry = (filePath: string, project: FilesProject | null): FileEntry => openedFiles.get(filePath) || agentFiles.get(filePath)
    || { ...pinnedFiles.get(filePath), ...openFileEntry(filePath, project) };
  const listingGroup = (filePath: string): AgentGroup | undefined => agentProjects.find(p => (p.files || []).some(f => f.filePath === filePath));
  const isGlobal = (filePath: string): boolean => globalFiles.some(f => f.filePath === filePath);

  // The groups, in the order they show.
  const cards = new Map<string, Card>();
  const card = (key: string, pinKey: string | null, label: string): Card => cardIn(cards, { key, pinKey, label });
  const agentCard = (group: AgentGroup): Card => card(group.folder, group.folder, group.shortName);
  const rootGroup = (project: FilesProject): AgentGroup | undefined => agentProjects.find(p => p.projectPath === project.root);
  // One pin for a project, whether the agent files or its opened ones show it.
  const projectCard = (project: FilesProject): Card => card(`open:${project.id}`, rootGroup(project)?.folder || project.root, project.name);
  if (show !== 'opened') {
    if (globalFiles.length) card('__global__', null, 'Global');
    for (const group of agentProjects) agentCard(group);
  }
  for (const project of projects) if (show === 'opened' || !rootGroup(project)) projectCard(project);

  /** The group a pinned file stays in; null for a file of no project. */
  const homeOf = (filePath: string): Card | null | undefined => {
    const project = projectFor(filePath);
    if (show === 'opened') return project ? projectCard(project) : null;
    if (isGlobal(filePath)) return cards.get('__global__');
    const listing = listingGroup(filePath);
    if (listing) return agentCard(listing);
    // The agent group of the folder around it, or its project's: the deeper folder wins.
    const around = agentGroupAround(agentProjects, filePath);
    const [folder] = project ? foldersAround(project, filePath) : [];
    if (around.group && (!project || around.depth >= (folder || '').length)) return agentCard(around.group);
    if (!project) return null;
    const group = rootGroup(project);
    return group ? agentCard(group) : projectCard(project);
  };

  const pinned: FileEntry[] = [];
  for (const [filePath, file] of pinnedFiles) {
    if (!matchesListed(filePath)) continue;
    const agent = agentFiles.get(filePath);
    // An agent file keeps the place its group shows (~/.claude, dev/app/), and
    // a project's file says its folder from the project's.
    const project = projectFor(filePath);
    const row = agent ? { ...file, ...agent }
      : openedFiles.get(filePath) || (project ? { ...file, ...openFileEntry(filePath, project) } : file);
    const home = homeOf(filePath);
    (home ? home.pins : pinned).push(row);
  }

  const unpinned = (files: FileEntry[] | undefined): FileEntry[] => (files || []).filter(file => !pinnedFiles.has(file.filePath) && matches(file.filePath));
  if (show !== 'opened') {
    if (globalFiles.length) card('__global__', null, 'Global').files = unpinned(globalFiles);
    for (const group of agentProjects) agentCard(group).files = unpinned(group.files);
  }

  // The dropped files, then the others open somewhere.
  const listed = show === 'agents' ? []
    : [...new Set([...openedFiles.keys(), ...openFiles.keys()])].filter(matchesListed);
  // The pinned files in the user's order, ahead of every other one.
  const pinnedOrder = [...pinnedFiles.keys()];
  const pinRank = (file: FileEntry): number => (pinnedFiles.has(file.filePath) ? pinnedOrder.indexOf(file.filePath) : pinnedOrder.length);
  let openedList: FileEntry[] = [];
  if (show === 'opened') {
    for (const filePath of listed) {
      if (pinnedFiles.has(filePath)) continue;
      const project = projectFor(filePath);
      if (project) projectCard(project).files.push(entry(filePath, project));
      else openedList.push(entry(filePath, null));
    }
  } else {
    openedList = listed.map((filePath) => {
      const project = projectFor(filePath);
      const projectName = project ? project.name : isGlobal(filePath) ? 'Global'
        : (listingGroup(filePath) || agentGroupAround(agentProjects, filePath).group)?.shortName || '';
      return { ...entry(filePath, project), projectName };
    }).sort((a, b) => (pinRank(a) - pinRank(b)) || compareOpenRows(a, b));
  }

  const order = (opened && opened.pinnedProjects) || [];
  const groups: FilesGroup[] = [];
  const pinnedGroups: FilesGroup[] = [];
  for (const { key, pinKey, label, pins, files } of cards.values()) {
    if (!pins.length && !files.length) continue;
    const group: FilesGroup = { key, ...(pinKey ? { pinKey } : {}), label, files: [...pins, ...files] };
    (pinKey && order.includes(pinKey) ? pinnedGroups : groups).push(group);
  }
  pinnedGroups.sort((a, b) => order.indexOf(String(a.pinKey)) - order.indexOf(String(b.pinKey)));

  return { pinned, pinnedGroups, opened: openedList, groups, filter: show };
}

/** Whether the sections hold no file at all. */
function filesSectionsEmpty(sections: FilesSections): boolean {
  return !sections.pinned.length && !sections.pinnedGroups.length && !sections.opened.length && !sections.groups.length;
}

export {
  FILES_FILTERS,
  FILES_FILTER_KEY,
  validFilesFilter,
  buildFilesSections,
  filesSectionsEmpty,
};
