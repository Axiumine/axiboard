// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions tab's list shows, worked out without a DOM tree (legacy sidebar.js built the
// elements as it went; this file builds the data the React tree draws). Everything a row, a slug
// group, a folder or a worktree shows is read from the page when the model is made, so a later
// render of the same model (a collapse, a rename) draws what the last `renderProjects` saw, as the
// elements it left on screen did.
import { cleanDisplayName, cliCanFork, formatDate, harnessIcon, harnessLabel, shortProjectPath, timeOf } from '../../../ui/utils';
import { ICONS } from '../../../ui/icons';
import { starIconSvg } from '../../../ui/star-icon';
import { propsOf } from '../../projects/html-nodes';
import { filterSessionsByPrefs, flatSessionsFolder, orderRenderItems, sessionFiltersActive, sessionFolderLabel, sortSessionsByOrder, truncateRenderItems } from '../session-list';
import type { RenderItem } from '../session-list';
import type { OrderEntry, SidebarFolder, SidebarSession } from '../types';
import { present } from '../../../../common/present';
import { isAwaiting } from '../../../state/session-awaiting';
import { env } from './env';
import { underHeadings } from './headings';
import { inSavedOrder, worktreesByParent } from './model-folders';
import type { Worktree } from './model-folders';
import type { FolderData, ItemData, ItemElement, SessionRowData, SessionsListData, SessionsModel, SlugGroupData, WorktreeData } from './model-types';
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

export { WORKTREE_PATTERN } from './model-folders';
export { starIconSvg } from '../../../ui/star-icon';
export type { FolderData, ItemData, ItemElement, SessionRowData, SessionsListData, SessionsModel, SlugGroupData, WorktreeData } from './model-types';

type Item = RenderItem<ItemElement>;

/** The folder label of a session of the flat list. */
type LabelOf = (session: SidebarSession) => string;

/** The row or the group an item stands for: its data, read from the page now. */
export function hydrate(element: ItemElement): ItemData {
  return element.kind === 'session' ? sessionRow(element.session, element.folderLabel) : slugGroup(element.slug, element.sessions, element.labelOf);
}

// ---- the processing ----

/** The items of a list, yet unordered: the sessions with no slug, then one per slug. */
function renderItems(filtered: SidebarSession[], labelOf: LabelOf): Item[] {
  const slugMap = new Map<string, SidebarSession[]>();
  const ungrouped: SidebarSession[] = [];
  for (const session of filtered) {
    if (session.slug) {
      let list = slugMap.get(session.slug);
      if (!list) {
        list = [];
        slugMap.set(session.slug, list);
      }
      list.push(session);
    } else {
      ungrouped.push(session);
    }
  }
  const allItems: Item[] = [];
  for (const session of ungrouped) {
    const isRunning = isSessionRunning(session.sessionId);
    allItems.push({ sortTime: timeOf(session.modified).getTime(), pinned: !!session.starred, running: isRunning, element: { id: 'si-' + session.sessionId, kind: 'session', session, folderLabel: labelOf(session) } });
  }
  for (const [slug, sessions] of slugMap) {
    const mostRecentTime = Math.max(...sessions.map((s) => timeOf(s.modified).getTime()));
    const hasRunning = sessions.some((s) => isSessionRunning(s.sessionId));
    const hasPinned = sessions.some((s) => s.starred);
    const only = sessions.length === 1 ? sessions[0] : undefined;
    const element: ItemElement = only ? { id: 'si-' + only.sessionId, kind: 'session', session: only, folderLabel: labelOf(only) } : { id: slugId(slug), kind: 'slug', slug, sessions, labelOf };
    allItems.push({ sortTime: mostRecentTime, pinned: hasPinned, running: hasRunning, element });
  }
  return allItems;
}

/** Process a list of sessions: filter, sort, slug-group, order, and truncate. `project` needs `.sessions`, a `.projectPath` used as the order key, and an optional `._projectMatchedOnly`. The flat list passes a synthetic folder (flatSessionsFolder) keyed FLAT_SESSIONS_KEY, whose `.folderLabels` tell each row where it lives. Returns { filtered, visible, older, sortOrderEntry } or null if the group should be skipped. */
export function processProjectSessions(
  project: SidebarFolder,
  resort: boolean | undefined,
  previousOrder: OrderEntry[] = env.sortedOrder,
): {
  filtered: SidebarSession[];
  visible: Item[];
  older: Item[];
  sortOrderEntry: OrderEntry;
} | null {
  const prefs = env.sessionListPrefs;
  let filtered = filterSessionsByPrefs(project.sessions, prefs, {
    isRunning: isSessionRunning,
    needsInput: (id) => env.attentionSessions.has(id),
  });
  const anyFilterActive = sessionFiltersActive(prefs) || env.searchMatchIds !== null;
  if (filtered.length === 0 && !project._projectMatchedOnly && (project.sessions.length > 0 || anyFilterActive)) return null;

  filtered = sortSessionsByOrder(filtered, prefs.order, isSessionRunning);

  const labelOf = (session: SidebarSession): string => project.folderLabels?.get(session.sessionId) || '';
  const allItems = renderItems(filtered, labelOf);

  // Sort render items: the chosen order, or the places rows already had
  const prevEntry = previousOrder.find((e) => e.projectPath === project.projectPath);
  const ordered = orderRenderItems(allItems, { order: prefs.order, resort, previousIds: prevEntry?.itemIds });

  // Truncate: a search or a filter shows everything it matches
  const { visible, older } = truncateRenderItems(ordered, {
    showAll: anyFilterActive,
    visibleCount: env.visibleSessionCount,
    maxAgeDays: env.sessionMaxAgeDays,
  });

  return {
    filtered,
    visible,
    older,
    sortOrderEntry: { projectPath: project.projectPath, itemIds: ordered.map((item) => item.element.id) },
  };
}

// ---- rows ----

const ICON = (html: string) => html;

/** The classes of what the session is. */
function kindClasses(session: SidebarSession): string[] {
  const classes: string[] = [];
  if (session.type === 'terminal') classes.push('is-terminal');
  if (session.runtime && session.runtime !== 'claude') classes.push('is-' + session.runtime);
  if (session.archived) classes.push('archived-item');
  return classes;
}

/** The classes of what the session is doing now. */
function stateClasses(id: string): string[] {
  const classes: string[] = [];
  if (env.activePtyIds.has(id)) classes.push('has-running-pty');
  if (env.attentionSessions.has(id)) classes.push('needs-attention');
  if (env.responseReadySessions.has(id)) classes.push('response-ready');
  if (env.sessionBusyState.get(id)) classes.push('cli-busy');
  if (env.sessionSubagentState && env.sessionSubagentState.get(id)) classes.push('subagent-busy');
  if (isAwaiting(id)) classes.push('session-awaiting');
  return classes;
}

/** Stands in a holder to learn what the shell (status-bar.ts) paints in the memory element and whether the middle line makes room for it. */
function paintedRam(sessionId: string): { ram: SessionRowData['ram']; hasRam: boolean } {
  const holder = document.createElement('div');
  const ramProbe = env.sessionMemoryElement(sessionId);
  holder.append(ramProbe);
  env.paintSessionMemory(ramProbe);
  return { ram: { props: propsOf(ramProbe), text: ramProbe.textContent || '' }, hasRam: holder.classList.contains('has-ram') };
}

/** The middle line: the project, the folder and the memory. */
function rowMiddle(session: SidebarSession, folderLabel: string): Pick<SessionRowData, 'middleClass' | 'owner' | 'folder' | 'ram'> {
  const { ram, hasRam } = paintedRam(session.sessionId);
  const owner = env.projectForSession ? env.projectForSession(session)?.project : null;
  return {
    middleClass: 'session-middle' + (folderLabel || owner ? '' : ' session-middle--bare') + (hasRam ? ' has-ram' : ''),
    owner: owner ? { name: owner.name } : null,
    folder: folderLabel ? { text: folderLabel, title: session.projectPath || folderLabel } : null,
    ram,
  };
}

type RowActionData = Pick<SessionRowData, 'archiveButton' | 'archiveTitle' | 'forkButton' | 'unreadTitle' | 'unreadIconHtml' | 'dismissible' | 'stopTitle'>;

/** What the row's buttons show. */
function rowActions(session: SidebarSession): RowActionData {
  const id = session.sessionId;
  const terminal = session.type === 'terminal';
  const dismissible = !!env.isDismissibleSession && env.isDismissibleSession(id);
  const unread = env.responseReadySessions.has(id);
  return {
    archiveButton: !terminal,
    archiveTitle: session.archived ? 'Unarchive' : 'Archive',
    forkButton: !terminal && cliCanFork(session.runtime),
    unreadTitle: unread ? 'Mark as read' : 'Mark as unread',
    unreadIconHtml: ICON(unread ? ICONS.markRead(14) : ICONS.markUnread(14)),
    dismissible,
    stopTitle: dismissible ? 'Dismiss session' : 'Stop session',
  };
}

type RowStarData = Pick<SessionRowData, 'starred' | 'pinTitle' | 'pinColor' | 'starHtml'>;

function rowStar(session: SidebarSession): RowStarData {
  const starred = !!session.starred;
  return {
    starred,
    pinTitle: starred ? 'Unpin session' : 'Pin session',
    pinColor: starred ? sessionStarColor(session) : '',
    starHtml: starIconSvg(starred),
  };
}

function rowMark(session: SidebarSession): Pick<SessionRowData, 'markTitle' | 'markIconHtml'> {
  const terminal = session.type === 'terminal';
  return {
    markTitle: terminal ? 'Terminal session' : `${harnessLabel(session.runtime)} session`,
    markIconHtml: terminal ? ICONS.terminal(14) : harnessIcon(session.runtime, 14),
  };
}

function rowChips(session: SidebarSession): Pick<SessionRowData, 'scheduleChipHtml' | 'launchChipHtml'> {
  const launch = env.launchChipHtml ? env.launchChipHtml(session, env.currentLaunchIndex()) : '';
  const chip = session.scheduleId && env.scheduleChipHtml ? env.scheduleChipHtml(session, { compact: true }) : null;
  return { scheduleChipHtml: chip, launchChipHtml: launch ? launch : null };
}

/** The row of a session: buildSessionItem's element as data. */
export function sessionRow(session: SidebarSession, folderLabel = ''): SessionRowData {
  const id = session.sessionId;
  const timeStr = formatDate(timeOf(session.modified));
  const displayName = cleanDisplayName(session.name || session.aiTitle || session.summary) ?? '';

  return {
    kind: 'session',
    id: 'si-' + id,
    sessionId: id,
    session,
    className: ['session-item', ...kindClasses(session), ...stateClasses(id)].join(' '),
    active: false,
    folderLabel,
    title: displayName,
    ...rowStar(session),
    ...rowMark(session),
    dotRunning: env.activePtyIds.has(id),
    leaveOut: env.searchMatchIds !== null,
    timeTitle: id,
    timeText: timeStr + (!env.hideSidebarMessageCount && session.messageCount ? ` · ${session.messageCount} msgs` : ''),
    ...rowChips(session),
    ...rowActions(session),
    ...rowMiddle(session, folderLabel),
  };
}

/** The running sessions of a group, then the others. */
function byRunning(sessions: SidebarSession[]): [SidebarSession[], SidebarSession[]] {
  const running: SidebarSession[] = [];
  const rest: SidebarSession[] = [];
  for (const session of sessions) {
    if (env.activePtyIds.has(session.sessionId)) running.push(session);
    else rest.push(session);
  }
  return [running, rest];
}

/** A group of sessions sharing a slug: buildSlugGroup's element as data. */
export function slugGroup(slug: string, sessions: SidebarSession[], labelOf: LabelOf = () => ''): SlugGroupData {
  const id = slugId(slug);
  const expanded = env.getExpandedSlugs().has(id);
  const mostRecent = sessions.reduce((a, b) => (timeOf(b.modified) > timeOf(a.modified) ? b : a), present(sessions[0], 'session of the group'));
  const name = cleanDisplayName(mostRecent.name || mostRecent.aiTitle || mostRecent.summary || slug);
  const timeText = formatDate(timeOf(mostRecent.modified));
  const hasRunning = sessions.some((s) => env.activePtyIds.has(s.sessionId));
  const [promotedSessions, restSessions] = byRunning(sessions);
  const row = (session: SidebarSession): SessionRowData => sessionRow(session, labelOf(session));
  const hasPromoted = promotedSessions.length > 0;
  const promoted = hasPromoted ? promotedSessions.map(row) : [];
  const rest = hasPromoted ? restSessions.map(row) : [];
  const all = hasPromoted ? [] : sessions.map(row);
  return {
    kind: 'slug',
    id,
    expanded,
    hasPromoted,
    name,
    hasRunning,
    countText: `${sessions.length} sessions`,
    timeText,
    folder: labelOf(mostRecent),
    promoted,
    rest,
    all,
    ordered: hasPromoted ? [...promoted, ...rest] : all,
  };
}

/** The rows of an item, in the order they are on screen. */
export function rowsOf(item: ItemData): SessionRowData[] {
  return item.kind === 'session' ? [item] : item.ordered;
}

// ---- stars ----

/** A pinned session's own star color (star-tints.js), so several pinned ones tell apart; '' when not pinned. */
export function sessionStarColor(session: SidebarSession | null | undefined): string {
  if (!session?.starred) return '';
  return StarTints.starTintColor(session.starTint, session.sessionId);
}

// ---- lists ----

/** The sessions list of a folder, a worktree or the flat list: buildSessionsList as data. */
export function sessionsList(folderKey: string, kind: SessionsListData['kind'], visible: Item[], older: Item[]): SessionsListData {
  const grouping = env.grouping(kind);
  const grouped = (items: ItemData[]) => (grouping ? underHeadings(items, grouping) : { items, headings: {} });
  const shown = grouped(visible.map((item) => hydrate(item.element)));
  const { items: olderItems, headings: olderHeadings } = grouped(older.map((item) => hydrate(item.element)));
  const olderRows = olderItems.flatMap(rowsOf);
  return {
    id: 'sessions-' + folderKey,
    folderKey,
    kind,
    visible: shown.items,
    older: olderItems,
    ...(grouping && { headings: { ...olderHeadings, ...shown.headings } }),
    // An older render item can be a slug group containing several sessions. Count the actual unarchived session rows so this label matches the archive confirmation and the work the archive button will perform.
    olderCount: olderRows.filter((row) => !row.session.archived).length,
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
  // eslint-disable-next-line no-unsanitized/property -- an icon of ui/icons.ts: no text from outside
  button.innerHTML = ICONS.schedule(16);
  env.decorateScheduleButton(button, env.schedulesForFolder(projectPath));
  return button.outerHTML;
}

const DAY_MS = 86400000;

/** Whether the most recent session of a list is older than the auto-collapse limit (and no search or filter is on). */
function staleList(filtered: SidebarSession[]): boolean {
  if (env.searchMatchIds !== null || sessionFiltersActive(env.sessionListPrefs)) return false;
  const mostRecent = filtered[0]?.modified;
  return !!mostRecent && Date.now() - new Date(mostRecent).getTime() > env.sessionMaxAgeDays * DAY_MS;
}

// ---- the model ----

export function collectKeys(model: { folders: FolderData[] | null; flat: SessionsListData | null }): { ids: Set<string>; keys: Set<string> } {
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
    for (const wt of folder.worktrees) {
      keys.add('ph-' + wt.id);
      addList(wt.list);
    }
  }
  if (model.flat) addList(model.flat);
  return { ids, keys };
}

/** What the lists shown hold, gathered as each is processed. */
type Seen = Pick<SessionsModel, 'sortedOrder' | 'shown'>;

function processed(project: SidebarFolder, resort: boolean | undefined, seen: Seen) {
  const result = processProjectSessions(project, resort);
  if (!result) return null;
  seen.sortedOrder.push(result.sortOrderEntry);
  seen.shown.push(...result.filtered);
  return result;
}

function worktreeData({ project, name }: Worktree, resort: boolean | undefined, seen: Seen): WorktreeData | null {
  const result = processed(project, resort, seen);
  if (!result) return null;
  const id = folderId(project.projectPath);
  return {
    project,
    id,
    name,
    taskButtonHtml: buttonHtml(env.createProjectTaskButton(project, true)),
    collapsed: staleList(result.filtered),
    list: sessionsList(id, 'worktree', result.visible, result.older),
  };
}

/** A folder and the worktrees under it, or null when the filters leave it out. */
function folderData(project: SidebarFolder, nested: Worktree[], resort: boolean | undefined, seen: Seen): FolderData | null {
  const result = processed(project, resort, seen);
  if (!result) return null;
  const { filtered, visible, older } = result;
  const fId = folderId(project.projectPath);

  // A folder that sits inside a project's folder is labelled by the project ("<project> · repos/website") instead of by its last two path segments.
  const rootLabel = env.projectRootLabel ? env.projectRootLabel(project.projectPath) : null;
  const folderMode = env.projectFolderMode ? env.projectFolderMode(project.projectPath) : null;
  const taskButtonHtml = buttonHtml(env.createProjectTaskButton(project));
  const list = sessionsList(fId, 'folder', visible, older);

  // Auto-collapse if most recent session is older than threshold, or project matched with no sessions
  const collapsed = !!project._projectMatchedOnly || staleList(filtered);
  const worktrees = nested.flatMap((worktree) => worktreeData(worktree, resort, seen) ?? []);

  return {
    project,
    id: fId,
    title: project.projectPath,
    shortName: rootLabel || shortProjectPath(project.projectPath),
    inProject: !!rootLabel,
    branchMark: folderMode === 'worktree',
    taskButtonHtml,
    scheduleButtonHtml: scheduleButtonHtml(project.projectPath),
    collapsed,
    list,
    worktrees,
  };
}

/** What the grouped list shows: renderProjects' tree as data. */
export function projectsModel(projectsIn: SidebarFolder[], resort: boolean | undefined): SessionsModel {
  const projects = inSavedOrder(projectsIn, env.sortedOrder, resort);
  const { worktreeMap, worktreeSet } = worktreesByParent(projects);
  const seen: Seen = { sortedOrder: [], shown: [] };
  const folders: FolderData[] = [];

  for (const project of projects) {
    // Skip worktree projects: they are rendered nested under their parent
    if (worktreeSet.has(project.projectPath)) continue;
    const folder = folderData(project, worktreeMap.get(project.projectPath) || [], resort, seen);
    if (folder) folders.push(folder);
  }

  return { folders, flat: null, ...seen, ...collectKeys({ folders, flat: null }) };
}

/** "Group by folders" off: one list of every folder's sessions, worktrees included, each row naming its folder. It is ordered and cut as one list, and keeps its order under one key like a folder does. */
export function flatModel(projects: SidebarFolder[], resort: boolean | undefined): SessionsModel {
  // The folder itself: a session's project is named beside it.
  const result = processProjectSessions(
    flatSessionsFolder(projects, (folderPath) => sessionFolderLabel(folderPath)),
    resort,
  );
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
