// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects view's helpers (legacy projects-view.js, from the top of the file to the
// sidebar's project list): navigation state per project, the project tree helpers, a project's
// and a track's identity (mark, colours), a session row, and the status dots. Same results,
// markup, storage keys and window.api calls as the legacy functions.
//
// createProjectHelpers builds them over a HelpersEnv (env.ts): the state and functions of the
// other classic scripts, read when used. The functions call each other through the returned
// object, so a test can stand in for one of them as it stubbed the global.
import { ICONS } from '../../ui/icons';
import { cleanDisplayName, escapeAttr, escapeHtml, harnessIcon, harnessLabel } from '../../ui/utils';
import type { HelpersEnv } from './env';
import { createHoverPreview } from './hover-preview';
import type { HoverPreview } from './hover-preview';
import { createElement } from 'react';
import { mountIsland } from '../../app/mount';
import { createSessionLaunches } from './session-launches';
import { batchListUpdates } from './list-render';
import { bumpSessionRowStatus, createSessionRowViews, isReactOwned, paneStarColors } from './session-row';
import { currentPainter } from '../../theme/paint';
import type { SessionRowViewsOf } from './session-row';
import type { SessionLaunches } from './session-launches';
import { queryAllInPage } from '../sidebar/owner-document';
import { GROUP_STATE_LABEL, GROUP_STATE_ORDER, PROJECT_DOT_STATES, PROJECT_WORKSPACE_TABS, saveProjectsUi } from './ui-state';
import type { LaunchTarget, PFolder, PProject, PSession, PTrack, ProjectNavigation, ProjectTree } from './types';

type ProjectOrId = PProject | string | null | undefined | { id?: string };

export interface TrackColors { fg: string; bg: string }

export interface TaskPseudoProject {
  id: string;
  projectPath: string;
  projectPaths: string[];
  tasks: Array<Record<string, unknown>>;
  taskError: string | null;
  hasTaskFile: boolean;
}

export interface SessionRowOptions {
  showTrack?: boolean;
  className?: string;
  hoverPreview?: boolean;
}

export function pathBasename(p: string): string {
  const parts = String(p || '').split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

export function isPathInside(child: string | null | undefined, root: string | null | undefined): boolean {
  if (!child || !root) return false;
  if (child === root) return true;
  return child.startsWith(root + '/') || child.startsWith(root + '\\');
}

/** A ReferenceError for a page global the legacy code read without a guard. */
function must<T>(name: string, value: T | undefined): T {
  if (value === undefined) throw new ReferenceError(`${name} is not defined`);
  return value;
}

export function createProjectHelpers(env: HelpersEnv, launches: SessionLaunches = createSessionLaunches(env), hover: HoverPreview = createHoverPreview(env)) {
  const idOf = (projectOrId: ProjectOrId): string | undefined => (typeof projectOrId === 'string' ? projectOrId : projectOrId?.id);
  const viewer = (): HTMLElement | null => document.getElementById('project-viewer');

  const h = {
    saveProjectsUi(): void { saveProjectsUi(env.projectsUi); },

    // --- Navigation: each project's tab and remembered session ---

    projectTab(projectOrId: ProjectOrId = env.projectsUi.selectedProjectId): string {
      const projectId = idOf(projectOrId);
      return h.projectNavigation(projectId).tab;
    },

    setProjectTab(projectOrId: ProjectOrId, tab: string): void {
      const projectId = idOf(projectOrId);
      if (!projectId || !PROJECT_WORKSPACE_TABS.has(tab)) return;
      h.projectNavigation(projectId).tab = tab;
      if (typeof env.noteScreen === 'function') env.noteScreen(); // the mouse's back button (nav-back.js)
    },

    projectNavigation(projectOrId: ProjectOrId = env.projectsUi.selectedProjectId): ProjectNavigation {
      const projectId = idOf(projectOrId);
      if (!projectId) return { tab: 'overview', sessionId: null };
      if (!env.projectsUi.navigationByProject.has(projectId)) {
        env.projectsUi.navigationByProject.set(projectId, { tab: 'overview', sessionId: null });
      }
      return env.projectsUi.navigationByProject.get(projectId)!;
    },

    /**
     * The page is about to show a tab other than Session. The session stays
     * remembered, so the Session tab can bring it back.
     */
    rememberProjectOverview(projectOrId: ProjectOrId): void {
      const state = h.projectNavigation(projectOrId);
      if (state.tab === 'session') state.tab = 'overview';
    },

    rememberProjectSession(projectOrId: ProjectOrId, sessionId: string | null | undefined): void {
      if (!sessionId) return;
      const state = h.projectNavigation(projectOrId);
      state.tab = 'session';
      state.sessionId = sessionId;
    },

    /** Keep remembered sessions valid when a newly launched/forked CLI gets its real id. */
    rekeyProjectSessionState(oldId: string | null | undefined, newId: string | null | undefined): void {
      if (!oldId || !newId || oldId === newId) return;
      for (const state of env.projectsUi.navigationByProject.values()) {
        if (state.sessionId === oldId) state.sessionId = newId;
      }
    },

    /** A destroyed terminal cannot be restored as a project's selected session. */
    forgetProjectSessionState(sessionId: string): void {
      for (const state of env.projectsUi.navigationByProject.values()) {
        if (state.sessionId !== sessionId) continue;
        if (state.tab === 'session') state.tab = 'overview';
        state.sessionId = null;
      }
    },

    /**
     * The session the project's Session tab would show, or null when the tab has
     * nothing to show: no remembered session, or one whose terminal is gone. A
     * stopped session last shown by its messages (stopped-session.js) needs none.
     */
    projectTabSession(project: PProject): PSession | null {
      const state = h.projectNavigation(project);
      const openSessions = env.openSessions;
      if (!state.sessionId || openSessions === undefined) return null;
      const entry = openSessions.get(state.sessionId);
      if (!entry && !(typeof env.stoppedSessionShown === 'function' && env.stoppedSessionShown(state.sessionId))) return null;
      const session = env.sessionMap.get(state.sessionId) || entry?.session;
      if (h.projectForSession(session)?.project?.id !== project.id) return null;
      return session as PSession;
    },

    /** Bring back the session projectTabSession gave, as it was last shown: its messages, or its terminal. */
    showTabSession(session: PSession): void {
      if (typeof env.stoppedSessionShown === 'function' && env.stoppedSessionShown(session.sessionId)) env.showStoppedSession(session);
      else env.showSession(session.sessionId);
    },

    // --- Icons ---

    /** The system's file manager, as the menus name it. */
    fileManagerName(): string {
      const platform = typeof window !== 'undefined' && window.api ? window.api.platform : '';
      return platform === 'darwin' ? 'Finder' : platform === 'win32' ? 'Explorer' : 'File Manager';
    },

    cliIcon(session: PSession, size = 14): string {
      if (session.type === 'terminal') return ICONS.terminal(size);
      return harnessIcon(session.runtime, size);
    },

    // --- Tree helpers ---

    currentProjectTree(): ProjectTree | null | undefined {
      return (env.searchMatchIds !== null || env.showArchived) ? env.cachedProjectTreeAll : env.cachedProjectTree;
    },

    findTreeProject(id: string | null | undefined): PProject | null {
      if (!id) return null;
      for (const tree of [env.cachedProjectTree, env.cachedProjectTreeAll]) {
        const found = (tree?.projects || []).find((p) => p.id === id);
        if (found) return found;
      }
      return null;
    },

    selectedProject(): PProject | null {
      return h.findTreeProject(env.projectsUi.selectedProjectId);
    },

    /**
     * Archived sessions of a project, or of one of its tracks ('general' for
     * none). They come from the full tree, since the working tree leaves them out.
     */
    archivedSessionsOf(project: PProject, trackKey: string | null = null): PSession[] {
      const full = (env.cachedProjectTreeAll?.projects || []).find((p) => p.id === project.id) || project;
      let list: PSession[];
      if (trackKey === null) list = [...(full.sessions || []), ...(full.tracks || []).flatMap((t) => t.sessions || [])];
      else if (trackKey === 'general') list = full.sessions || [];
      else list = (full.tracks || []).find((t) => t.id === trackKey)?.sessions || [];
      return list.filter((s) => s.archived).sort((a, b) => env.sessionEventTime(b) - env.sessionEventTime(a));
    },

    /** The closed-by-default "Archived · N" section: a hairline, a toggle line, and the dimmed rows when open. */
    buildArchivedSection(project: PProject, sessions: PSession[], key: string, { showTrack, rowClass }: { showTrack?: boolean; rowClass?: string }): HTMLElement {
      // The section element is the root of its React parts (its toggle and rows), so they work wherever it is put.
      const wrap = document.createElement('div');
      wrap.className = 'archived-sec';
      const views = rowViews();
      // The rows' state is read here, once each in order, as the rows were built.
      const rowModels = env.projectsUi.archivedOpen[key] ? sessions.map((s) => views.sessionRowModel(project, s, { showTrack, className: rowClass })) : [];
      mountIsland(wrap, createElement(views.ArchivedSectionParts, { project, sessions, sectionKey: key, options: { showTrack: showTrack as boolean, rowClass: rowClass as string }, rowModels }), { sync: true });
      return wrap;
    },

    projectSessionsAll(project: PProject): PSession[] {
      const all = [...(project.sessions || [])];
      for (const track of project.tracks || []) all.push(...(track.sessions || []));
      return all;
    },

    pathBasename,

    isPathInside,

    /**
     * Label for a Folder (Sessions tab) whose path sits under a project's root:
     * "<project name> · <relative path>". Null for every other folder.
     */
    projectRootLabel(projectPath: string): string | null {
      for (const project of env.cachedProjectTreeAll?.projects || []) {
        if (!h.isPathInside(projectPath, project.root)) continue;
        if (projectPath === project.root) return project.name;
        return `${project.name} · ${projectPath.slice(project.root.length + 1)}`;
      }
      return null;
    },

    /** 'in-place' or 'worktree' for a folder some project attached, else null. */
    projectFolderMode(projectPath: string): string | null {
      for (const project of env.cachedProjectTreeAll?.projects || []) {
        const folder = (project.folders || []).find((f: PFolder) => f.path === projectPath);
        if (folder) return folder.mode as string;
      }
      return null;
    },

    /** The branch a project's worktrees use, for labels. */
    projectBranchName(project: PProject): string | null | undefined {
      return project.sharedBranch === false ? null : (project.branchName || project.slug);
    },

    /** Project a session belongs to: explicit id first, then its folder's location. */
    projectForSession(session: PSession | null | undefined): { project: PProject; byCwd: boolean } | null {
      if (!session) return null;
      if (session.projectId) {
        const explicit = h.findTreeProject(session.projectId);
        if (explicit) return { project: explicit, byCwd: false };
      }
      for (const project of env.cachedProjectTreeAll?.projects || []) {
        if (h.isPathInside(session.projectPath, project.root)) return { project, byCwd: true };
      }
      return null;
    },

    // Both trees must reference the same session objects as the Sessions tab, so
    // a pin, rename or exit changes every view at once.
    dedupTree(tree: ProjectTree | null | undefined): void {
      for (const project of tree?.projects || []) {
        const lists = [project.sessions, ...(project.tracks || []).map((t) => t.sessions)];
        for (const list of lists) {
          for (let i = 0; i < list.length; i++) {
            const s = list[i];
            if (env.sessionMap.has(s.sessionId)) {
              Object.assign(env.sessionMap.get(s.sessionId)!, s);
              list[i] = env.sessionMap.get(s.sessionId)!;
            } else {
              env.sessionMap.set(s.sessionId, s);
            }
          }
        }
      }
    },

    /** A just-launched session has no transcript yet; show it under its project now. */
    injectPendingIntoTree(session: PSession | null | undefined): void {
      if (!session?.projectId) return;
      for (const tree of [env.cachedProjectTree, env.cachedProjectTreeAll]) {
        const project = (tree?.projects || []).find((p) => p.id === session.projectId);
        if (!project) continue;
        const track = session.trackId ? (project.tracks || []).find((t) => t.id === session.trackId) : null;
        const list = track ? track.sessions : project.sessions;
        if (!list.some((s) => s.sessionId === session.sessionId)) list.unshift(session);
      }
    },

    removeSessionFromTrees(sessionId: string): void {
      for (const tree of [env.cachedProjectTree, env.cachedProjectTreeAll]) {
        for (const project of tree?.projects || []) {
          project.sessions = project.sessions.filter((s) => s.sessionId !== sessionId);
          for (const track of project.tracks || []) {
            track.sessions = track.sessions.filter((s) => s.sessionId !== sessionId);
          }
        }
      }
    },

    /** Every path the task runner should know about for the tree's projects. */
    treeTaskPaths(tree: ProjectTree | null | undefined): string[] {
      const paths = new Set<string>();
      for (const project of tree?.projects || []) {
        paths.add(project.root);
        for (const folder of project.folders || []) paths.add(folder.path);
      }
      return [...paths];
    },

    /** The launch target a project's or track's New session button hands to the popover. */
    launchTargetFor(project: PProject, track: PTrack | null = null): LaunchTarget {
      return {
        projectPath: track?.cwd || project.defaultCwd || project.root,
        projectId: project.id,
        trackId: track?.id || null,
        projectName: project.name,
      };
    },

    /**
     * A stand-in "project" for the task runner that carries every task from every
     * attached folder plus the project root. Each task remembers the folder it
     * came from so start/stop/log target the right one.
     */
    taskPseudoProject(project: PProject): TaskPseudoProject {
      const paths = [project.root, ...(project.folders || []).map((f) => f.path)];
      const unique = [...new Set(paths)];
      const contributing = unique.filter((p) => (env.tasksByPath.get(p)?.tasks || []).length);
      const multi = contributing.length > 1;
      const tasks: Array<Record<string, unknown>> = [];
      let taskError: string | null = null;
      let hasTaskFile = false;
      for (const p of unique) {
        const entry = env.tasksByPath.get(p);
        if (!entry) continue;
        if (entry.error && !taskError) taskError = `${h.pathBasename(p)}: ${entry.error}`;
        if (entry.hasTaskFile) hasTaskFile = true;
        for (const task of entry.tasks || []) {
          tasks.push({ ...task, projectPath: p, groupLabel: multi ? h.pathBasename(p) : null });
        }
      }
      return { id: project.id, projectPath: project.root, projectPaths: unique, tasks, taskError, hasTaskFile };
    },

    runningTasksFor(project: PProject): number {
      return h.taskPseudoProject(project).tasks.filter((t) => (t.run as { running?: boolean } | null | undefined)?.running).length;
    },

    /** The header's Schedules button: a count of the project's scheduled tasks, tinted while any is on. */
    scheduleButtonHtml(project: PProject, id: string, small = false): string {
      const schedules = typeof env.schedulesForProject === 'function' ? env.schedulesForProject(project) : [];
      const on = schedules.filter((s) => s.enabled).length;
      const cls = schedules.length ? (on ? ' has-schedules' : ' has-schedules all-off') : '';
      return `<button type="button" class="ws-btn${small ? ' ws-btn--sm' : ''} ws-schedule-btn${cls}" id="${id}" title="${schedules.length ? `${schedules.length} scheduled task${schedules.length === 1 ? '' : 's'}` : 'New scheduled task'}">${env.PICONS.clock(small ? 11 : 12)}<span>Schedules</span><span class="ws-badge" ${schedules.length ? '' : 'style="display:none"'}>${schedules.length || ''}</span></button>`;
    },

    /** A track's +: straight to its CLI when it has one, else the shared Project View menu. */
    async launchFromTrack(project: PProject, track: PTrack | null, anchor: unknown): Promise<void> {
      const target = h.launchTargetFor(project, track);
      if (track?.cli) {
        const options = await env.resolveDefaultSessionOptions(target);
        options.runtime = track.cli;
        env.launchNewSession(target, options);
        return;
      }
      env.showNewSessionMenu(project, track, anchor);
    },

    // --- Identity ---

    projectHue(id: unknown): number {
      let hue = 0;
      for (let i = 0; i < String(id).length; i++) hue = (hue * 31 + String(id).charCodeAt(i)) >>> 0;
      return hue % 360;
    },

    projectInitials(name: unknown): string {
      // Only words that start with a letter or digit count, so "Organization & SSO"
      // is OS and not O&. Hyphens and underscores separate words too.
      const words = String(name || '').trim().split(/[\s_-]+/).filter((w) => /^[\p{L}\p{N}]/u.test(w));
      if (!words.length) return '?';
      if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
      return (words[0][0] + words[1][0]).toUpperCase();
    },

    /** The project's square: its own picture, else its initials on its own colour. */
    markHtml(project: PProject, size = 28, extraClass = ''): string {
      // Not draggable: a drag on the row moves the project, not its picture.
      if (project.iconUrl) {
        return `<span class="proj-mark proj-mark--icon ${extraClass}" style="width:${size}px;height:${size}px;"><img src="${escapeAttr(project.iconUrl)}" alt="" draggable="false"></span>`;
      }
      const hue = h.projectHue(project.id);
      const fontSize = Math.round(size * 0.4);
      return `<span class="proj-mark ${extraClass}" style="width:${size}px;height:${size}px;font-size:${fontSize}px;background:hsla(${hue},70%,60%,0.18);color:hsl(${hue},80%,72%);">${escapeHtml(h.projectInitials(project.name))}</span>`;
    },

    /**
     * The sidebar's square, as a button: a click picks the project's picture, and
     * a camera shows in its corner under the pointer.
     */
    markButtonHtml(project: PProject, size = 28): string {
      return `<button type="button" class="proj-mark-btn" title="Change the project's icon" aria-label="Change the icon of ${escapeAttr(project.name)}">${h.markHtml(project, size)}<span class="proj-mark-camera" aria-hidden="true">${env.PICONS.camera(10)}</span></button>`;
    },

    /**
     * One color per track, spread around the wheel from the project's own hue so
     * two tracks in a project never share one. General is grey.
     */
    trackColors(project: PProject, track: PTrack | null | undefined): TrackColors {
      if (!track) return { fg: '#9090a8', bg: 'rgba(255,255,255,0.08)' };
      const index = Math.max(0, (project.tracks || []).findIndex((t) => t.id === track.id));
      const hue = Math.round((h.projectHue(project.id) + 40 + index * 137.5) % 360);
      return { fg: `hsl(${hue},78%,72%)`, bg: `hsla(${hue},70%,60%,0.16)` };
    },

    trackTagHtml(project: PProject, track: PTrack | null | undefined): string {
      const c = h.trackColors(project, track);
      return `<span class="pane-tag" style="color:${c.fg};background:${c.bg}">${escapeHtml(track ? track.name : 'General')}</span>`;
    },

    cliLabel(session: PSession): string {
      if (session.type === 'terminal') return 'Terminal';
      return harnessLabel(session.runtime);
    },

    sessionTitle(session: PSession): string {
      return cleanDisplayName(session.name || session.aiTitle || session.summary) || 'New session';
    },

    /** Archive or unarchive a session. Archiving a live session stops it first. */
    async toggleArchiveSession(session: PSession): Promise<void> {
      const newVal = session.archived ? 0 : 1;
      if (newVal && env.activePtyIds.has(session.sessionId)) { await window.api.stopSession(session.sessionId); env.pollActiveSessions(); }
      await window.api.archiveSession(session.sessionId, newVal);
      if (newVal) env.forgetTerminalHistory(session.sessionId);
      session.archived = newVal;
      env.loadProjects();
    },

    /**
     * The J row: title over one meta line (dot, track label, CLI, age, size). The row element is
     * the root of its React parts (SessionRowParts, session-row.tsx), so its buttons work wherever
     * the caller puts it; the row's own click and context menu are its handlers, as before.
     */
    buildSessionRow(project: PProject, session: PSession, { showTrack = true, className = 'pane-session', hoverPreview = false }: SessionRowOptions = {}): HTMLElement {
      const views = rowViews();
      const id = session.sessionId;
      const model = views.sessionRowModel(project, session, { showTrack, className });
      const row = document.createElement('div');
      row.className = model.className;
      row.dataset.sessionId = id;
      mountIsland(row, createElement(views.SessionRowParts, { model, handlers: views.sessionRowHandlers(session, model, hoverPreview) }), { sync: true });
      // After the root's listeners: a button that stopped the click (React) keeps it from the row.
      row.onclick = (e) => { if ((e as unknown as { cancelBubble: boolean }).cancelBubble) return; if (hoverPreview) hover.hideSessionHoverPreview(id); env.selectSession(session); };
      row.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (hoverPreview) hover.hideSessionHoverPreview(id);
        env.showContextMenu(env.sessionMenuItems(session), { x: e.clientX, y: e.clientY });
      };
      if (hoverPreview) hover.attachSessionHoverPreview(row, session);
      return row;
    },

    /** A row's star: outlined, or filled in the session's own tint when pinned. */
    paintPaneStar(pin: HTMLElement, session: PSession): void {
      const pinned = !!session.starred;
      pin.classList.toggle('pinned', pinned);
      pin.title = pinned ? 'Unstar session' : 'Star session';
      pin.setAttribute('aria-label', pin.title);
      pin.setAttribute('aria-pressed', String(pinned));
      const color = pinned ? env.sessionStarColor(session) : '';
      // In the theme's terms; the row draws it again at a theme change (SessionRowParts).
      paneStarColors.set(pin, color);
      pin.style.color = color ? String(currentPainter().style({ color }).color) : '';
      pin.innerHTML = env.starIconSvg(pinned, 13);
    },

    // --- Status ---

    sessionState(session: PSession): string {
      const id = session.sessionId;
      if (must('attentionSessions', env.attentionSessions).has(id)) return 'attention';
      if (env.isSessionRunning(id)) return 'running';
      return '';
    },

    /**
     * What a session is doing, for the roll-up dot: 'running' while the CLI is
     * working, 'ready' when it has finished and nobody has looked, 'attention'
     * when it wants an answer, 'idle' for a live session doing none of those.
     */
    sessionActivity(session: PSession): string {
      const id = session.sessionId;
      const alive = env.isSessionRunning(id);
      // Unread is a reminder, so it must not hide live work or a request for input.
      if (must('attentionSessions', env.attentionSessions).has(id)) return 'attention';
      if (alive && must('sessionBusyState', env.sessionBusyState).get(id) === true) return 'running';
      // The main agent waits while a subagent works: work all the same.
      if (alive && env.sessionSubagentState !== undefined && env.sessionSubagentState.get(id) === true) return 'subagent';
      if (must('responseReadySessions', env.responseReadySessions).has(id)) return 'ready';
      return alive ? 'idle' : '';
    },

    /**
     * The dot on a project row. A project back from snooze shows violet ahead of
     * everything else: opening it clears the marker at once, and the session
     * state shows from then on. The marker comes from the stored wake time, so
     * it survives a restart.
     */
    projectDotState(project: PProject): string {
      if (env.projectWokeAt(project, Date.now())) return 'woke';
      return h.groupState(h.projectSessionsAll(project));
    },

    /** The strongest state among these sessions: needs-you beats working beats unread. */
    groupState(sessions: PSession[]): string {
      let best = '';
      for (const s of sessions) {
        const st = h.sessionActivity(s);
        if (st === 'attention') return 'attention';
        if (st && (!best || GROUP_STATE_ORDER.indexOf(st) < GROUP_STATE_ORDER.indexOf(best))) best = st;
      }
      return best;
    },

    stateDot(state: string, extraClass = ''): string {
      const label = GROUP_STATE_LABEL[state] || '';
      return `<span class="proj-dot ${state} ${extraClass}"${label ? ` title="${label}"` : ''}></span>`;
    },

    applyProjectDotState(dot: Element, state: string): void {
      for (const name of PROJECT_DOT_STATES) dot.classList.toggle(name, state === name);
      if (GROUP_STATE_LABEL[state]) (dot as HTMLElement).title = GROUP_STATE_LABEL[state]; else dot.removeAttribute('title');
    },

    updateProjectHeaderStatus(project: PProject): void {
      // The dot has a slot of its own: the title line also holds the header's buttons.
      const projectViewer = viewer();
      const titleLine = projectViewer?.querySelector('.ws-title-status') || projectViewer?.querySelector('.ws-title-line');
      if (!titleLine) return;
      const state = h.groupState(h.projectSessionsAll(project));
      const dot = titleLine.querySelector('.proj-dot--lg');
      if (!state) dot?.remove();
      else if (dot) h.applyProjectDotState(dot, state);
      else titleLine.insertAdjacentHTML('beforeend', h.stateDot(state, 'proj-dot--lg'));
      const tabDot = projectViewer!.querySelector('.ws-tab[data-tab="session"] .proj-dot');
      if (tabDot) h.applyProjectDotState(tabDot, h.sessionTabState(project));
    },

    /** The dot on the Session tab: what the session it shows is doing. */
    sessionTabState(project: PProject): string {
      const session = h.projectTabSession(project);
      return session ? h.sessionActivity(session) : '';
    },

    /** Roll running / attention up onto every project row, card and session row. */
    updateProjectStatusDots(): void {
      const applyState = (el: Element, state: string): void => {
        const dot = el.querySelector(':scope > .proj-dot, :scope > .proj-status > .proj-dot, :scope > .proj-side > .proj-status > .proj-dot, :scope > .tcard-h > .proj-dot');
        if (!dot) return;
        h.applyProjectDotState(dot, state);
      };
      const project = h.selectedProject();
      if (project) h.updateProjectHeaderStatus(project);
      const apply = (el: Element, sessions: PSession[]): void => applyState(el, h.groupState(sessions));
      // The project list renders once for all its rows (list-render.ts).
      batchListUpdates(() => queryAllInPage<HTMLElement>('.proj-row[data-project-id]').forEach((row) => {
        const rowProject = h.findTreeProject(row.dataset.projectId);
        if (!rowProject) return;
        const state = h.projectDotState(rowProject);
        // A row of the React list takes its dot from the update below (syncProjectSide).
        if (!isReactOwned(row)) applyState(row, state);
        env.syncProjectSide(row, rowProject, state);
        env.applyProjectSubline(row, rowProject);
      }));
      document.querySelectorAll<HTMLElement>('.tcard[data-track-key]').forEach((el) => {
        const cardProject = h.findTreeProject(el.dataset.projectId);
        if (!cardProject) return;
        const key = el.dataset.trackKey;
        const sessions = key === 'general' ? cardProject.sessions : ((cardProject.tracks as PTrack[]).find((t) => t.id === key)?.sessions || []);
        apply(el, sessions);
      });
      queryAllInPage<HTMLElement>('.pane-session[data-session-id], .tcard-session[data-session-id]').forEach((el) => {
        // A row of a React tree draws its dot and star again itself (bumpSessionRowStatus, below).
        if (isReactOwned(el)) return;
        const session = env.sessionMap.get(el.dataset.sessionId as string);
        // A pin from the phone, or from another row of the same session.
        const pin = el.querySelector<HTMLElement>('.pane-pin');
        if (session && pin && pin.getAttribute('aria-pressed') !== String(!!session.starred)) h.paintPaneStar(pin, session);
        const dot = el.querySelector('.session-status-dot');
        if (!session || !dot) return;
        const state = h.sessionState(session);
        dot.classList.toggle('running', state === 'running');
        dot.classList.toggle('needs-attention', state === 'attention');
      });
      bumpSessionRowStatus();
      // The Time and State groupings move a session between sections when it
      // starts or stops. Drawers whose rows did not change stay as they are.
      env.refreshProjectDrawers();
      // A session that starts needing input wakes its snoozed project, and a
      // snoozed project has no row while the shelf is closed, so the dots cannot
      // carry that change. Compare the snoozed set instead.
      if (env.projectSnoozedKey(h.currentProjectTree()?.projects || []) !== env.projectsUi.snoozedKey) env.renderProjectList();
      // The Sessions tab's "Stop N running" and Add to split follow the sessions (sessions-tab.js).
      if (typeof env.refreshSessionsBar === 'function') env.refreshSessionsBar();
    },
  };
  let views: SessionRowViewsOf | null = null;
  // Made on first use: they close over `h`, complete by then.
  const rowViews = (): SessionRowViewsOf => (views ??= createSessionRowViews(env, h, launches, hover));
  rowViewsOf.set(h, rowViews);
  return h;
}

export type ProjectHelpers = ReturnType<typeof createProjectHelpers>;

const rowViewsOf = new WeakMap<object, () => SessionRowViewsOf>();
/** The session row and archived section components of `helpers` (React, session-row.tsx). */
export function sessionRowViewsOf(helpers: ProjectHelpers): SessionRowViewsOf {
  return (rowViewsOf.get(helpers) as () => SessionRowViewsOf)();
}
