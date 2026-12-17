// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions tab's list shows, worked out without a DOM tree (legacy sidebar.js built the
// elements as it went; this file builds the data the React tree draws). Everything a row, a slug
// group, a folder or a worktree shows is read from the page when the model is made, so a later
// render of the same model (a collapse, a rename) draws what the last `renderProjects` saw, as the
// elements it left on screen did.
import { cleanDisplayName, cliCanFork, formatDate, harnessIcon, harnessLabel, shortProjectPath } from '../../../ui/utils';
import { ICONS } from '../../../ui/icons';
import { propsOf } from '../../projects/html-nodes';
import {
  filterSessionsByPrefs, flatSessionsFolder, orderRenderItems, sessionFiltersActive, sessionFolderLabel, sortSessionsByOrder,
  truncateRenderItems,
} from '../session-list';
import type { RenderItem } from '../session-list';
import type { OrderEntry, SidebarFolder, SidebarSession } from '../types';
import { env } from './env';
import * as StarTints from '../../../../../shared/src/star-tints';

/** A session counts as running while its PTY is alive, or while it's pending: a just-launched session has no PTY in activePtyIds until the next poll. A pending session no longer counts once its process died (marked exited) or its start failed (its terminal is closed). */
export function isSessionRunning(sessionId: string): boolean {
  if (env.activePtyIds.has(sessionId)) return true;
  const pending = env.pendingSessions.get(sessionId);
  return !!pending && !pending.exited && !env.openSessions.get(sessionId)?.closed;
}

export function slugId(slug: string): string {
  return 'slug-' + slug.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function folderId(projectPath: string): string {
  return 'project-' + projectPath.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/** A Claude worktree folder: <repo>/.claude/worktrees/<name>. */
export const WORKTREE_PATTERN = /^(.+?)\/\.claude\/worktrees\/([^/]+)\/?$/;

// ---- what a row, a group and a list show ----

/** A session row: everything the element of buildSessionItem held. */
export interface SessionRowData {
  kind: 'session';
  /** 'si-<sessionId>'. */
  id: string;
  sessionId: string;
  /** The record the row was made from (the folder's, not necessarily sessionMap's). */
  session: SidebarSession;
  /** The row's classes, without `active`. */
  className: string;
  active: boolean;
  /** Where the flat list says the row lives. */
  folderLabel: string;
  title: string;
  starred: boolean;
  pinTitle: string;
  pinColor: string;
  starHtml: string;
  markTitle: string;
  markIconHtml: string;
  dotRunning: boolean;
  /** While searching, an X leaves the row out. */
  leaveOut: boolean;
  timeTitle: string;
  timeText: string;
  scheduleChipHtml: string | null;
  launchChipHtml: string | null;
  archiveButton: boolean;
  archiveTitle: string;
  forkButton: boolean;
  unreadTitle: string;
  unreadIconHtml: string;
  dismissible: boolean;
  stopTitle: string;
  middleClass: string;
  /** The project the session belongs to (its name is the span's text; may be empty). */
  owner: { name: string } | null;
  folder: { text: string; title: string } | null;
  /** The memory element as the shell painted it (app/shell/status-bar.ts): its attributes (as props) and text. */
  ram: { props: Record<string, unknown>; text: string };
}

/** A group of sessions sharing a slug (two or more). */
export interface SlugGroupData {
  kind: 'slug';
  /** 'slug-<slug>'. */
  id: string;
  /** The group starts open (its id is saved as expanded). */
  expanded: boolean;
  hasPromoted: boolean;
  name: string;
  hasRunning: boolean;
  countText: string;
  timeText: string;
  folder: string;
  /** With a running session: the running rows, then "+ N more" and the rest. */
  promoted: SessionRowData[];
  rest: SessionRowData[];
  /** Without one: every row. */
  all: SessionRowData[];
  /** The rows in the order they are on screen (the archive button goes through them). */
  ordered: SessionRowData[];
}

export type ItemData = SessionRowData | SlugGroupData;

/** The `element` of a render item while it is ordered and cut: its id (what the order is kept by) and what it is made of; `hydrate` makes the row or group from it. */
export type ItemElement =
  | { id: string; kind: 'session'; session: SidebarSession; folderLabel: string }
  | { id: string; kind: 'slug'; slug: string; sessions: SidebarSession[]; labelOf: (session: SidebarSession) => string };

type Item = RenderItem<ItemElement>;

/** The row or the group an item stands for: its data, read from the page now. */
export function hydrate(element: ItemElement): ItemData {
  return element.kind === 'session' ? sessionRow(element.session, element.folderLabel) : slugGroup(element.slug, element.sessions, element.labelOf);
}

/** A list of rows: a folder's, a worktree's or the flat list's. */
export interface SessionsListData {
  /** 'sessions-<folder id>'. */
  id: string;
  folderKey: string;
  kind: 'folder' | 'worktree' | 'flat';
  visible: ItemData[];
  older: ItemData[];
  /** The sessions in the older rows that are not archived: the toggle's number. */
  olderCount: number;
  /** Every session row in the older list, in order. */
  olderRows: SessionRowData[];
}

/** A Claude worktree under its folder. */
export interface WorktreeData {
  project: SidebarFolder;
  /** The folder id of the worktree. */
  id: string;
  name: string;
  taskButtonHtml: string | null;
  collapsed: boolean;
  list: SessionsListData;
}

/** A folder with its header buttons, its list and its worktrees. */
export interface FolderData {
  project: SidebarFolder;
  id: string;
  title: string;
  shortName: string;
  inProject: boolean;
  branchMark: boolean;
  taskButtonHtml: string | null;
  scheduleButtonHtml: string;
  collapsed: boolean;
  list: SessionsListData;
  worktrees: WorktreeData[];
}

export interface SessionsModel {
  /** The folders (grouped by folders), or null for the flat list. */
  folders: FolderData[] | null;
  flat: SessionsListData | null;
  sortedOrder: OrderEntry[];
  /** Every session of the lists shown. */
  shown: SidebarSession[];
  /** The ids of every row and group on screen. */
  ids: Set<string>;
  /** The key of every collapsible header, group and older list on screen. */
  keys: Set<string>;
}

// ---- the processing ----

/** Process a list of sessions: filter, sort, slug-group, order, and truncate. `project` needs `.sessions`, a `.projectPath` used as the order key, and an optional `._projectMatchedOnly`. The flat list passes a synthetic folder (flatSessionsFolder) keyed FLAT_SESSIONS_KEY, whose `.folderLabels` tell each row where it lives. Returns { filtered, visible, older, sortOrderEntry } or null if the group should be skipped. */
export function processProjectSessions(project: SidebarFolder, resort: boolean | undefined, previousOrder: OrderEntry[] = env.sortedOrder): {
  filtered: SidebarSession[];
  visible: Item[];
  older: Item[];
  sortOrderEntry: OrderEntry;
} | null {
  const prefs = env.sessionListPrefs;
  let filtered = filterSessionsByPrefs(project.sessions, prefs, {
    isRunning: isSessionRunning,
    needsInput: id => env.attentionSessions.has(id),
  });
  const anyFilterActive = sessionFiltersActive(prefs) || env.searchMatchIds !== null;
  if (filtered.length === 0 && !project._projectMatchedOnly && (project.sessions.length > 0 || anyFilterActive)) return null;

  filtered = sortSessionsByOrder(filtered, prefs.order, isSessionRunning);

  // Slug grouping
  const labelOf = (session: SidebarSession): string => project.folderLabels?.get(session.sessionId) || '';
  const slugMap = new Map<string, SidebarSession[]>();
  const ungrouped: SidebarSession[] = [];
  for (const session of filtered) {
    if (session.slug) {
      let list = slugMap.get(session.slug);
      if (!list) { list = []; slugMap.set(session.slug, list); }
      list.push(session);
    } else {
      ungrouped.push(session);
    }
  }
  const allItems: Item[] = [];
  for (const session of ungrouped) {
    const isRunning = isSessionRunning(session.sessionId);
    allItems.push({ sortTime: new Date(session.modified as string).getTime(), pinned: !!session.starred, running: isRunning, element: { id: 'si-' + session.sessionId, kind: 'session', session, folderLabel: labelOf(session) } });
  }
  for (const [slug, sessions] of slugMap) {
    const mostRecentTime = Math.max(...sessions.map(s => new Date(s.modified as string).getTime()));
    const hasRunning = sessions.some(s => isSessionRunning(s.sessionId));
    const hasPinned = sessions.some(s => s.starred);
    const element: ItemElement = sessions.length === 1
      ? { id: 'si-' + sessions[0].sessionId, kind: 'session', session: sessions[0], folderLabel: labelOf(sessions[0]) }
      : { id: slugId(slug), kind: 'slug', slug, sessions, labelOf };
    allItems.push({ sortTime: mostRecentTime, pinned: hasPinned, running: hasRunning, element });
  }

  // Sort render items: the chosen order, or the places rows already had
  const prevEntry = previousOrder.find(e => e.projectPath === project.projectPath);
  const ordered = orderRenderItems(allItems, { order: prefs.order, resort, previousIds: prevEntry?.itemIds });

  // Truncate: a search or a filter shows everything it matches
  const { visible, older } = truncateRenderItems(ordered, {
    showAll: anyFilterActive,
    visibleCount: env.visibleSessionCount,
    maxAgeDays: env.sessionMaxAgeDays,
  });

  return {
    filtered, visible, older,
    sortOrderEntry: { projectPath: project.projectPath, itemIds: ordered.map(item => item.element.id) },
  };
}

// ---- rows ----

/** The folder label of a session of the flat list. */
type LabelOf = (session: SidebarSession) => string;

const ICON = (html: string) => html;

/** The row of a session: buildSessionItem's element as data. */
export function sessionRow(session: SidebarSession, folderLabel = ''): SessionRowData {
  const id = session.sessionId;
  const classes = ['session-item'];
  if (session.type === 'terminal') classes.push('is-terminal');
  if (session.runtime && session.runtime !== 'claude') classes.push('is-' + session.runtime);
  if (session.archived) classes.push('archived-item');
  if (env.activePtyIds.has(id)) classes.push('has-running-pty');
  if (env.attentionSessions.has(id)) classes.push('needs-attention');
  if (env.responseReadySessions.has(id)) classes.push('response-ready');
  if (env.sessionBusyState.get(id)) classes.push('cli-busy');
  if (env.sessionSubagentState && env.sessionSubagentState.get(id)) classes.push('subagent-busy');

  const timeStr = formatDate(new Date(session.modified as string));
  const displayName = cleanDisplayName(session.name || session.aiTitle || session.summary) as string;
  const starred = !!session.starred;
  const terminal = session.type === 'terminal';

  // Stands in a holder to learn what the shell (status-bar.ts) paints in the memory element and whether the middle line makes room for it.
  const holder = document.createElement('div');
  const ramProbe = env.sessionMemoryElement(id);
  holder.append(ramProbe);
  env.paintSessionMemory(ramProbe);

  const owner = env.projectForSession ? env.projectForSession(session)?.project : null;
  const launch = env.launchChipHtml ? env.launchChipHtml(session, env.currentLaunchIndex()) : '';
  const dismissible = !!env.isDismissibleSession && env.isDismissibleSession(id);
  const unread = env.responseReadySessions.has(id);
  const chip = session.scheduleId && env.scheduleChipHtml ? env.scheduleChipHtml(session, { compact: true }) : null;

  return {
    kind: 'session',
    id: 'si-' + id,
    sessionId: id,
    session,
    className: classes.join(' '),
    active: false,
    folderLabel,
    title: displayName,
    starred,
    pinTitle: starred ? 'Unstar session' : 'Star session',
    pinColor: starred ? sessionStarColor(session) : '',
    starHtml: starIconSvg(starred),
    markTitle: terminal ? 'Terminal session' : `${harnessLabel(session.runtime)} session`,
    markIconHtml: terminal ? ICONS.terminal(14) : harnessIcon(session.runtime, 14),
    dotRunning: env.activePtyIds.has(id),
    leaveOut: env.searchMatchIds !== null,
    timeTitle: id,
    timeText: timeStr + (session.messageCount ? ' · ' + session.messageCount + ' msgs' : ''),
    scheduleChipHtml: chip,
    launchChipHtml: launch ? launch : null,
    archiveButton: !terminal,
    archiveTitle: session.archived ? 'Unarchive' : 'Archive',
    forkButton: !terminal && cliCanFork(session.runtime),
    unreadTitle: unread ? 'Mark as read' : 'Mark as unread',
    unreadIconHtml: ICON(unread ? ICONS.markRead(14) : ICONS.markUnread(14)),
    dismissible,
    stopTitle: dismissible ? 'Dismiss session' : 'Stop session',
    middleClass: 'session-middle' + ((folderLabel || owner) ? '' : ' session-middle--bare') + (holder.classList.contains('has-ram') ? ' has-ram' : ''),
    owner: owner ? { name: owner.name } : null,
    folder: folderLabel ? { text: folderLabel, title: session.projectPath || folderLabel } : null,
    ram: { props: propsOf(ramProbe), text: ramProbe.textContent || '' },
  };
}

/** A group of sessions sharing a slug: buildSlugGroup's element as data. */
export function slugGroup(slug: string, sessions: SidebarSession[], labelOf: LabelOf = () => ''): SlugGroupData {
  const id = slugId(slug);
  const expanded = env.getExpandedSlugs().has(id);
  const mostRecent = sessions.reduce((a, b) => (new Date(b.modified as string) > new Date(a.modified as string) ? b : a));
  const name = cleanDisplayName(mostRecent.name || mostRecent.aiTitle || mostRecent.summary || slug) as string;
  const timeText = formatDate(new Date(mostRecent.modified as string));
  const hasRunning = sessions.some(s => env.activePtyIds.has(s.sessionId));
  const promotedSessions: SidebarSession[] = [];
  const restSessions: SidebarSession[] = [];
  for (const session of sessions) {
    if (env.activePtyIds.has(session.sessionId)) promotedSessions.push(session);
    else restSessions.push(session);
  }
  const row = (session: SidebarSession): SessionRowData => sessionRow(session, labelOf(session));
  const hasPromoted = promotedSessions.length > 0;
  const promoted = hasPromoted ? promotedSessions.map(row) : [];
  const rest = hasPromoted ? restSessions.map(row) : [];
  const all = hasPromoted ? [] : sessions.map(row);
  return {
    kind: 'slug', id, expanded, hasPromoted, name, hasRunning,
    countText: `${sessions.length} sessions`,
    timeText,
    folder: labelOf(mostRecent),
    promoted, rest, all,
    ordered: hasPromoted ? [...promoted, ...rest] : all,
  };
}

/** The rows of an item, in the order they are on screen. */
export function rowsOf(item: ItemData): SessionRowData[] {
  return item.kind === 'session' ? [item] : item.ordered;
}

// ---- stars ----


/** The star of a session row, outlined, or filled when pinned. */
export function starIconSvg(filled: boolean, size = 14): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.78 5.63L21 9.54l-4.5 4.39 1.06 6.2L12 17.2l-5.56 2.93 1.06-6.2L3 9.54l6.22-.91L12 3z"/></svg>`;
}

/** A pinned session's own star color (star-tints.js), so several pinned ones tell apart; '' when not pinned. */
export function sessionStarColor(session: SidebarSession | null | undefined): string {
  if (!session?.starred) return '';
  return StarTints.starTintColor(session.starTint, session.sessionId);
}

// ---- lists ----

/** The sessions list of a folder, a worktree or the flat list: buildSessionsList as data. */
function sessionsList(folderKey: string, kind: SessionsListData['kind'], visible: Item[], older: Item[]): SessionsListData {
  const olderItems = older.map(item => hydrate(item.element));
  const olderRows = olderItems.flatMap(rowsOf);
  return {
    id: 'sessions-' + folderKey,
    folderKey,
    kind,
    visible: visible.map(item => hydrate(item.element)),
    older: olderItems,
    // An older render item can be a slug group containing several sessions. Count the actual unarchived session rows so this label matches the archive confirmation and the work the archive button will perform.
    olderCount: olderRows.filter(row => !row.session.archived).length,
    olderRows,
  };
}

/** The button of a header made by another script (the task button), as markup. */
function buttonHtml(button: HTMLElement | null): string | null {
  return button ? button.outerHTML : null;
}

/** The folder's scheduled-tasks button: a plain clock, tinted and counted when it has schedules. */
function scheduleButtonHtml(projectPath: string): string {
  const button = document.createElement('button');
  button.className = 'project-schedule-btn';
  button.innerHTML = ICONS.schedule(16);
  env.decorateScheduleButton(button, env.schedulesForFolder(projectPath));
  return button.outerHTML;
}

const DAY_MS = 86400000;

/** Whether the most recent session of a list is older than the auto-collapse limit (and no search or filter is on). */
function staleList(filtered: SidebarSession[]): boolean {
  if (env.searchMatchIds !== null || sessionFiltersActive(env.sessionListPrefs)) return false;
  const mostRecent = filtered[0]?.modified;
  return !!mostRecent && (Date.now() - new Date(mostRecent).getTime()) > env.sessionMaxAgeDays * DAY_MS;
}

// ---- the model ----

function collectKeys(model: { folders: FolderData[] | null; flat: SessionsListData | null }): { ids: Set<string>; keys: Set<string> } {
  const ids = new Set<string>();
  const keys = new Set<string>();
  const addList = (list: SessionsListData): void => {
    keys.add('older-' + list.folderKey);
    for (const item of [...list.visible, ...list.older]) {
      ids.add(item.id);
      if (item.kind === 'slug') {
        keys.add(item.id);
        for (const row of item.ordered) ids.add(row.id);
      }
    }
  };
  for (const folder of model.folders || []) {
    keys.add('ph-' + folder.id);
    addList(folder.list);
    for (const wt of folder.worktrees) { keys.add('ph-' + wt.id); addList(wt.list); }
  }
  if (model.flat) addList(model.flat);
  return { ids, keys };
}

/** What the grouped list shows: renderProjects' tree as data. */
export function projectsModel(projectsIn: SidebarFolder[], resort: boolean | undefined): SessionsModel {
  let projects = projectsIn;
  // Sort project groups using sortedOrder as source of truth
  const saved = env.sortedOrder;
  if (!resort && saved.length > 0) {
    const orderIndex = new Map(saved.map((e, i) => [e.projectPath, i]));
    projects = [...projects].sort((a, b) => {
      const aPos = orderIndex.get(a.projectPath);
      const bPos = orderIndex.get(b.projectPath);
      if (aPos !== undefined && bPos !== undefined) return aPos - bPos;
      if (aPos === undefined && bPos !== undefined) return -1;
      if (aPos !== undefined && bPos === undefined) return 1;
      return 0;
    });
  }
  // projects are now in the correct order (data order for resort, preserved order otherwise)

  // Detect worktree projects and group them under their parent
  const worktreeMap = new Map<string, { project: SidebarFolder; name: string }[]>(); // parentPath → [worktree, ...]
  const worktreeSet = new Set<string>();
  for (const project of projects) {
    const match = project.projectPath.match(WORKTREE_PATTERN);
    if (match) {
      const [parentPath, name] = match.slice(1) as [string, string]; // the pattern's two groups: the repository and the worktree
      let list = worktreeMap.get(parentPath);
      if (!list) { list = []; worktreeMap.set(parentPath, list); }
      list.push({ project, name });
      worktreeSet.add(project.projectPath);
    }
  }

  const sortedOrder: OrderEntry[] = [];
  const shown: SidebarSession[] = [];
  const folders: FolderData[] = [];

  for (const project of projects) {
    // Skip worktree projects: they are rendered nested under their parent
    if (worktreeSet.has(project.projectPath)) continue;

    const result = processProjectSessions(project, resort);
    if (!result) continue;
    const { filtered, visible, older, sortOrderEntry } = result;
    sortedOrder.push(sortOrderEntry);
    shown.push(...filtered);
    const fId = folderId(project.projectPath);

    // A folder that sits inside a project's folder is labelled by the project ("<project> · repos/website") instead of by its last two path segments.
    const rootLabel = env.projectRootLabel ? env.projectRootLabel(project.projectPath) : null;
    const folderMode = env.projectFolderMode ? env.projectFolderMode(project.projectPath) : null;
    const taskButtonHtml = buttonHtml(env.createProjectTaskButton(project));
    const list = sessionsList(fId, 'folder', visible, older);

    // Auto-collapse if most recent session is older than threshold, or project matched with no sessions
    let collapsed = false;
    if (project._projectMatchedOnly) collapsed = true;
    else if (staleList(filtered)) collapsed = true;

    const worktrees: WorktreeData[] = [];
    for (const { project: wt, name } of worktreeMap.get(project.projectPath) || []) {
      const wtResult = processProjectSessions(wt, resort);
      if (!wtResult) continue;
      sortedOrder.push(wtResult.sortOrderEntry);
      shown.push(...wtResult.filtered);
      const wtFId = folderId(wt.projectPath);
      worktrees.push({
        project: wt,
        id: wtFId,
        name,
        taskButtonHtml: buttonHtml(env.createProjectTaskButton(wt, true)),
        collapsed: staleList(wtResult.filtered),
        list: sessionsList(wtFId, 'worktree', wtResult.visible, wtResult.older),
      });
    }

    folders.push({
      project, id: fId, title: project.projectPath,
      shortName: rootLabel || shortProjectPath(project.projectPath),
      inProject: !!rootLabel,
      branchMark: folderMode === 'worktree',
      taskButtonHtml,
      scheduleButtonHtml: scheduleButtonHtml(project.projectPath),
      collapsed,
      list,
      worktrees,
    });
  }

  return { folders, flat: null, sortedOrder, shown, ...collectKeys({ folders, flat: null }) };
}

/** "Group by folders" off: one list of every folder's sessions, worktrees included, each row naming its folder. It is ordered and cut as one list, and keeps its order under one key like a folder does. */
export function flatModel(projects: SidebarFolder[], resort: boolean | undefined): SessionsModel {
  // The folder itself: a session's project is named beside it.
  const result = processProjectSessions(flatSessionsFolder(projects, folderPath => sessionFolderLabel(folderPath)), resort);
  const sortedOrder: OrderEntry[] = [];
  const shown: SidebarSession[] = [];
  let flat: SessionsListData | null = null;
  if (result) {
    sortedOrder.push(result.sortOrderEntry);
    shown.push(...result.filtered);
    flat = sessionsList('flat', 'flat', result.visible, result.older);
  }
  return { folders: null, flat, sortedOrder, shown, ...collectKeys({ folders: null, flat }) };
}
