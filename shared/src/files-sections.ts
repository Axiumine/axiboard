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

/** A group as it may arrive: one of another version of the app may list no files. */
type ArrivedGroup = Omit<AgentGroup, 'files'> & { files?: FileEntry[] | undefined };

type ProjectId = string | number | null;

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
  projectId?: ProjectId;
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
  return [project.root, ...(project.folders || []).map((folder) => folder && folder.path)].filter((root): root is string => !!root && (filePath.startsWith(`${root}/`) || filePath.startsWith(`${root}\\`))).sort((a, b) => b.length - a.length);
}

/**
 * The project a file is listed under: the one whose Files tab has it open,
 * else the one with the deepest folder around it; null for none.
 */
function projectOfFile(projects: FilesProject[], filePath: string, projectId?: ProjectId): FilesProject | null {
  const opened = projects.find((project) => projectId != null && String(project.id) === String(projectId));
  if (opened) return opened;
  let found: FilesProject | null = null;
  let depth = 0;
  for (const project of projects) {
    const [root] = foldersAround(project, filePath);
    if (root && root.length > depth) {
      found = project;
      depth = root.length;
    }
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
function agentGroupAround(agentProjects: ArrivedGroup[], filePath: string): { group: ArrivedGroup | null; depth: number } {
  let group: ArrivedGroup | null = null;
  let depth = 0;
  for (const project of agentProjects) {
    const [root] = foldersAround({ root: project.projectPath }, filePath);
    if (root && root.length > depth) {
      group = project;
      depth = root.length;
    }
  }
  return { group, depth };
}

// String(): a row that lacks a name sorts as localeCompare reads an argument that is none.
const byName = (a: string | undefined, b: string | undefined): number => String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true });

/** By project name, then file name; the files of no project last. */
function compareOpenRows(a: FileEntry, b: FileEntry): number {
  return Number(!a.projectName) - Number(!b.projectName) || byName(a.projectName, b.projectName) || byName(a.filename, b.filename) || byName(a.filePath, b.filePath);
}

/** Every agent file by path, the first place it is found winning. */
function agentFilesByPath(agents: AgentFiles | null | undefined): Map<string, FileEntry> {
  const byPath = new Map<string, FileEntry>();
  const add = (file: FileEntry | null | undefined): void => {
    if (file && file.filePath && !byPath.has(file.filePath)) byPath.set(file.filePath, file);
  };
  for (const file of (agents && agents.global && agents.global.files) || []) add(file);
  const groups: ArrivedGroup[] = (agents && agents.projects) || [];
  for (const project of groups) for (const file of project.files || []) add(file);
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

/** The agent files, as the sections look them up. */
function agentSources(agents: AgentFiles | null | undefined): { agentFiles: Map<string, FileEntry>; globalFiles: FileEntry[]; agentProjects: ArrivedGroup[] } {
  return {
    agentFiles: agentFilesByPath(agents),
    globalFiles: (agents && agents.global && agents.global.files) || [],
    agentProjects: (agents && agents.projects) || [],
  };
}

/** What the sections are made from, resolved. */
interface Source {
  agents: AgentFiles | null | undefined;
  opened: OpenedFiles | null | undefined;
  show: FilesFilter;
  matchIds: Set<string> | null;
  open: OpenFile[];
  projects: FilesProject[];
  query: string;
}

/** The lookups every section reads. */
function listingOf({ agents, opened, show, matchIds, open, projects, query }: Source) {
  const matches = (filePath: string): boolean => !matchIds || matchIds.has(filePath);
  const { agentFiles, globalFiles, agentProjects } = agentSources(agents);
  const openedFiles = new Map<string, FileEntry>(((opened && opened.opened) || []).map((file) => [file.filePath, file]));
  // A row that is none, or has no path, is left out.
  const pinnedRows: (FileEntry | null | undefined)[] = (opened && opened.pinned) || [];
  const pinnedFiles = new Map<string, FileEntry>(pinnedRows.filter((file): file is FileEntry => !!(file && file.filePath)).map((file) => [file.filePath, file]));
  const openFiles = new Map<string, OpenFile>(open.map((file) => [file.filePath, file]));
  // The search index has no open file as such: its path is looked at too.
  const words = query.trim().toLowerCase();
  const matchesListed = (filePath: string): boolean => matches(filePath) || (!!words && openFiles.has(filePath) && filePath.toLowerCase().includes(words));
  const projectFor = (filePath: string): FilesProject | null => projectOfFile(projects, filePath, openFiles.get(filePath)?.projectId);
  // A pinned file open somewhere keeps what is known of it (found or not, when changed).
  const entry = (filePath: string, project: FilesProject | null): FileEntry => openedFiles.get(filePath) || agentFiles.get(filePath) || { ...pinnedFiles.get(filePath), ...openFileEntry(filePath, project) };
  const listingGroup = (filePath: string): ArrivedGroup | undefined => agentProjects.find((p) => (p.files || []).some((f) => f.filePath === filePath));
  const isGlobal = (filePath: string): boolean => globalFiles.some((f) => f.filePath === filePath);
  return {
    show,
    projects,
    agentFiles,
    globalFiles,
    agentProjects,
    openedFiles,
    pinnedFiles,
    openFiles,
    matches,
    matchesListed,
    projectFor,
    entry,
    listingGroup,
    isGlobal,
  };
}

type Listing = ReturnType<typeof listingOf>;

/** The groups, in the order they show. */
function cardsOf({ show, projects, globalFiles, agentProjects }: Listing) {
  const cards = new Map<string, Card>();
  const card = (key: string, pinKey: string | null, label: string): Card => cardIn(cards, { key, pinKey, label });
  const agentCard = (group: ArrivedGroup): Card => card(group.folder, group.folder, group.shortName);
  const rootGroup = (project: FilesProject): ArrivedGroup | undefined => agentProjects.find((p) => p.projectPath === project.root);
  // One pin for a project, whether the agent files or its opened ones show it.
  const projectCard = (project: FilesProject): Card => card(`open:${project.id}`, rootGroup(project)?.folder || project.root, project.name);
  if (show !== 'opened') {
    if (globalFiles.length) card('__global__', null, 'Global');
    for (const group of agentProjects) agentCard(group);
  }
  for (const project of projects) if (show === 'opened' || !rootGroup(project)) projectCard(project);
  return { cards, card, agentCard, rootGroup, projectCard };
}

type Cards = ReturnType<typeof cardsOf>;

/** Where a pinned file that no agent group lists stays: the group of the folder around it, or its project's; the deeper folder wins. */
function aroundHome(listing: Listing, groups: Cards, filePath: string, project: FilesProject | null): Card | null {
  const around = agentGroupAround(listing.agentProjects, filePath);
  const [folder] = project ? foldersAround(project, filePath) : [];
  if (around.group && (!project || around.depth >= (folder || '').length)) return groups.agentCard(around.group);
  if (!project) return null;
  const group = groups.rootGroup(project);
  return group ? groups.agentCard(group) : groups.projectCard(project);
}

/** The group a pinned file stays in; null for a file of no project. */
function homeOf(listing: Listing, groups: Cards, filePath: string): Card | null | undefined {
  const project = listing.projectFor(filePath);
  if (listing.show === 'opened') return project ? groups.projectCard(project) : null;
  if (listing.isGlobal(filePath)) return groups.cards.get('__global__');
  const listed = listing.listingGroup(filePath);
  return listed ? groups.agentCard(listed) : aroundHome(listing, groups, filePath, project);
}

/**
 * A pinned file's row. An agent file keeps the place its group shows (~/.claude, dev/app/), and a project's file
 * says its folder from the project's.
 */
function pinnedRow(listing: Listing, filePath: string, file: FileEntry): FileEntry {
  const agent = listing.agentFiles.get(filePath);
  const project = listing.projectFor(filePath);
  if (agent) return { ...file, ...agent };
  return listing.openedFiles.get(filePath) || (project ? { ...file, ...openFileEntry(filePath, project) } : file);
}

/** Puts each pinned file in its group's pins; returns those of no project. */
function pinFiles(listing: Listing, groups: Cards): FileEntry[] {
  const pinned: FileEntry[] = [];
  for (const [filePath, file] of listing.pinnedFiles) {
    if (!listing.matchesListed(filePath)) continue;
    const row = pinnedRow(listing, filePath, file);
    const home = homeOf(listing, groups, filePath);
    (home ? home.pins : pinned).push(row);
  }
  return pinned;
}

/** The agent files of each group that are not pinned. */
function fillAgentCards(listing: Listing, groups: Cards): void {
  const { show, globalFiles, agentProjects, pinnedFiles, matches } = listing;
  const unpinned = (files: FileEntry[] | undefined): FileEntry[] => (files || []).filter((file) => !pinnedFiles.has(file.filePath) && matches(file.filePath));
  if (show !== 'opened') {
    if (globalFiles.length) groups.card('__global__', null, 'Global').files = unpinned(globalFiles);
    for (const group of agentProjects) groups.agentCard(group).files = unpinned(group.files);
  }
}

/** "Opened files": each in its project's group; returns those of no project. */
function openedByProject(listing: Listing, groups: Cards, listed: string[]): FileEntry[] {
  const loose: FileEntry[] = [];
  for (const filePath of listed) {
    if (listing.pinnedFiles.has(filePath)) continue;
    const project = listing.projectFor(filePath);
    if (project) groups.projectCard(project).files.push(listing.entry(filePath, project));
    else loose.push(listing.entry(filePath, null));
  }
  return loose;
}

/** The name "All" puts beside an opened file: its project's, else that of the agent files it is among. */
function listedName(listing: Listing, filePath: string, project: FilesProject | null): string {
  if (project) return project.name;
  if (listing.isGlobal(filePath)) return 'Global';
  return (listing.listingGroup(filePath) || agentGroupAround(listing.agentProjects, filePath).group)?.shortName || '';
}

/** "All": every opened file, with its project's name, the pinned ones first. */
function openedFlat(listing: Listing, listed: string[]): FileEntry[] {
  const { pinnedFiles } = listing;
  // The pinned files in the user's order, ahead of every other one.
  const pinnedOrder = [...pinnedFiles.keys()];
  const pinRank = (file: FileEntry): number => (pinnedFiles.has(file.filePath) ? pinnedOrder.indexOf(file.filePath) : pinnedOrder.length);
  return listed
    .map((filePath) => {
      const project = listing.projectFor(filePath);
      const projectName = listedName(listing, filePath, project);
      return { ...listing.entry(filePath, project), projectName };
    })
    .sort((a, b) => pinRank(a) - pinRank(b) || compareOpenRows(a, b));
}

/** The rows of "Opened": the dropped files, then the others open somewhere. */
function openedRows(listing: Listing, groups: Cards): FileEntry[] {
  const { show, openedFiles, openFiles, matchesListed } = listing;
  const listed = show === 'agents' ? [] : [...new Set([...openedFiles.keys(), ...openFiles.keys()])].filter(matchesListed);
  return show === 'opened' ? openedByProject(listing, groups, listed) : openedFlat(listing, listed);
}

/** The cards that hold a file, the pinned projects' apart and in the user's order. */
function filledGroups(cards: Map<string, Card>, opened: OpenedFiles | null | undefined): { groups: FilesGroup[]; pinnedGroups: FilesGroup[] } {
  const order = (opened && opened.pinnedProjects) || [];
  const groups: FilesGroup[] = [];
  const pinnedGroups: FilesGroup[] = [];
  for (const { key, pinKey, label, pins, files } of cards.values()) {
    if (!pins.length && !files.length) continue;
    const group: FilesGroup = { key, ...(pinKey ? { pinKey } : {}), label, files: [...pins, ...files] };
    (pinKey && order.includes(pinKey) ? pinnedGroups : groups).push(group);
  }
  pinnedGroups.sort((a, b) => order.indexOf(String(a.pinKey)) - order.indexOf(String(b.pinKey)));
  return { groups, pinnedGroups };
}

/** The sections of the tab. */
function buildFilesSections({ agents, opened, filter, matchIds = null, open = [], projects = [], query = '' }: FilesSectionsInput = {}): FilesSections {
  const show = validFilesFilter(filter);
  const listing = listingOf({ agents, opened, show, matchIds, open, projects, query });
  const cards = cardsOf(listing);
  const pinned = pinFiles(listing, cards);
  fillAgentCards(listing, cards);
  const openedList = openedRows(listing, cards);
  const { groups, pinnedGroups } = filledGroups(cards.cards, opened);
  return { pinned, pinnedGroups, opened: openedList, groups, filter: show };
}

/** Whether the sections hold no file at all. */
function filesSectionsEmpty(sections: FilesSections): boolean {
  return !sections.pinned.length && !sections.pinnedGroups.length && !sections.opened.length && !sections.groups.length;
}

/** Where a pinned file goes when moved one step up (-1) or down (+1); null when it cannot. */
function pinnedStep(pinnedPaths: readonly string[], filePath: string, step: number): number | null {
  const from = pinnedPaths.indexOf(filePath);
  const to = from + step;
  if (from < 0 || to < 0 || to >= pinnedPaths.length) return null;
  return to;
}

/**
 * Where a pinned project or file goes when moved one step up or down among
 * those in sight (a file: among the pinned ones of its group): the index, among
 * all the pinned ones, of the neighbour it passes. Null when it cannot.
 */
function pinnedShownStep(allKeys: readonly string[], shownKeys: readonly string[], key: string, step: number): number | null {
  const to = pinnedStep(shownKeys, key, step);
  if (to === null) return null;
  const index = allKeys.indexOf(String(shownKeys[to]));
  return index < 0 || !allKeys.includes(key) ? null : index;
}

export { FILES_FILTERS, FILES_FILTER_KEY, validFilesFilter, buildFilesSections, filesSectionsEmpty, pinnedStep, pinnedShownStep };
