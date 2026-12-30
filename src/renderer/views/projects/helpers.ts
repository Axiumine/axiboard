// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects view's helpers (legacy projects-view.js, from the top of the file to the
// sidebar's project list): navigation state per project, the project tree helpers, a project's
// and a track's identity (mark, colours), a session row, and the status dots. Same results,
// markup, storage keys and window.api calls as the legacy functions.
//
// createProjectHelpers builds them over a HelpersEnv (env.ts): the state and functions of the
// other classic scripts, read when used. The functions call each other through the returned
// object, so a test can stand in for one of them as it stubbed the global. Navigation is in
// helpers-navigation.ts, the status dots in helpers-status.ts.
import { present } from '../../../common/present';
import { ICONS } from '../../ui/icons';
import { cleanDisplayName, escapeAttr, escapeHtml, harnessIcon, harnessLabel } from '../../ui/utils';
import type { HelpersEnv } from './env';
import { createHoverPreview } from './hover-preview';
import type { HoverPreview } from './hover-preview';
import { createElement } from 'react';
import { mountIsland } from '../../app/mount';
import { toggleSessionArchive } from './archive-session';
import { createSessionLaunches } from './session-launches';
import { batchListUpdates } from './list-model';
import { dedupTree, injectPendingIntoTree, treeTaskPaths } from './project-trees';
import { createSessionRowViews, isReactOwned, paneStarColors } from './session-row';
import { currentPainter } from '../../theme/paint';
import type { SessionRowViewsOf } from './session-row';
import type { SessionLaunches } from './session-launches';
import { navigationHelpers, sessionStateHelpers } from './helpers-navigation';
import { activityHelpers, dotUpdateHelpers, statusHelpers } from './helpers-status';
import type { LaunchTarget, PFolder, PProject, PSession, PTrack, ProjectTree, TaskEntry, TracksOf } from './types';

export interface TrackColors {
  fg: string;
  bg: string;
}

export interface TaskPseudoProject {
  id: string;
  projectPath: string;
  projectPaths: string[];
  tasks: NonNullable<TaskEntry['tasks']>;
  taskError: string | null;
  hasTaskFile: boolean;
}

export interface SessionRowOptions {
  showTrack?: boolean | undefined;
  className?: string | undefined;
  hoverPreview?: boolean;
}

export function pathBasename(p: string): string {
  const parts = String(p || '')
    .split(/[\\/]/)
    .filter(Boolean);
  return parts[parts.length - 1] || p;
}

export function isPathInside(child: string | null | undefined, root: string | null | undefined): boolean {
  if (!child || !root) return false;
  if (child === root) return true;
  return child.startsWith(root + '/') || child.startsWith(root + '\\');
}

const viewer = (): HTMLElement | null => document.getElementById('project-viewer');

/** What the groups of helpers ask of each other: each names what it takes, and calls it on the object that holds them all. */
interface Peers {
  findTreeProject(id: string | null | undefined): PProject | null;
  isPathInside(child: string | null | undefined, root: string | null | undefined): boolean;
  pathBasename(p: string): string;
  taskPseudoProject(project: PProject): TaskPseudoProject;
  launchTargetFor(project: PProject, track?: PTrack | null): LaunchTarget;
  projectHue(id: unknown): number;
  projectInitials(name: unknown): string;
  markHtml(project: PProject, size?: number, extraClass?: string): string;
  trackColors(project: TracksOf, track: PTrack | null | undefined): TrackColors;
  groupState(sessions: PSession[]): string;
  projectSessionsAll(project: { sessions?: PSession[]; tracks?: PTrack[] }): PSession[];
  applyProjectDotState(dot: HTMLElement, state: string): void;
  stateDot(state: string, extraClass?: string): string;
  sessionTabState(project: PProject): string;
}

function treeHelpers(env: HelpersEnv, h: () => Pick<Peers, 'findTreeProject'>) {
  return {
    // --- Tree helpers ---

    currentProjectTree(): ProjectTree | null | undefined {
      return env.searchMatchIds !== null || env.showArchived ? env.cachedProjectTreeAll : env.cachedProjectTree;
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
      return h().findTreeProject(env.projectsUi.selectedProjectId);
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

    projectSessionsAll(project: { sessions?: PSession[]; tracks?: PTrack[] }): PSession[] {
      const all = [...(project.sessions || [])];
      for (const track of project.tracks || []) all.push(...(track.sessions || []));
      return all;
    },
  };
}

function folderHelpers(env: HelpersEnv, h: () => Pick<Peers, 'findTreeProject' | 'isPathInside'>) {
  return {
    pathBasename,

    isPathInside,

    /**
     * Label for a Folder (Sessions tab) whose path sits under a project's root:
     * "<project name> · <relative path>". Null for every other folder.
     */
    projectRootLabel(projectPath: string): string | null {
      for (const project of env.cachedProjectTreeAll?.projects || []) {
        if (!h().isPathInside(projectPath, project.root)) continue;
        if (projectPath === project.root) return project.name;
        return `${project.name} · ${projectPath.slice(project.root.length + 1)}`;
      }
      return null;
    },

    /** 'in-place' or 'worktree' for a folder some project attached, else null. */
    projectFolderMode(projectPath: string): string | null | undefined {
      for (const project of env.cachedProjectTreeAll?.projects || []) {
        const folder = (project.folders || []).find((f: PFolder) => f.path === projectPath);
        if (folder) return folder.mode;
      }
      return null;
    },

    /** The branch a project's worktrees use, for labels. */
    projectBranchName(project: PProject): string | null | undefined {
      return project.sharedBranch === false ? null : project.branchName || project.slug;
    },

    /** Project a session belongs to: explicit id first, then its folder's location. */
    projectForSession(session: PSession | null | undefined): { project: PProject; byCwd: boolean } | null {
      if (!session) return null;
      if (session.projectId) {
        const explicit = h().findTreeProject(session.projectId);
        if (explicit) return { project: explicit, byCwd: false };
      }
      for (const project of env.cachedProjectTreeAll?.projects || []) {
        if (h().isPathInside(session.projectPath, project.root)) return { project, byCwd: true };
      }
      return null;
    },
  };
}

function treeEditHelpers(env: HelpersEnv) {
  return {
    // Both trees must reference the same session objects as the Sessions tab, so
    // a pin, rename or exit changes every view at once.
    dedupTree(tree: ProjectTree | null | undefined): void {
      dedupTree(tree, env.sessionMap);
    },

    /** A just-launched session has no transcript yet; show it under its project now. */
    injectPendingIntoTree(session: PSession | null | undefined): void {
      injectPendingIntoTree(session, [env.cachedProjectTree, env.cachedProjectTreeAll]);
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
    treeTaskPaths,
  };
}

function taskHelpers(env: HelpersEnv, h: () => Pick<Peers, 'pathBasename' | 'taskPseudoProject'>) {
  return {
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
      const tasks: TaskPseudoProject['tasks'] = [];
      let taskError: string | null = null;
      let hasTaskFile = false;
      for (const p of unique) {
        const entry = env.tasksByPath.get(p);
        if (!entry) continue;
        if (entry.error && !taskError) taskError = `${h().pathBasename(p)}: ${entry.error}`;
        if (entry.hasTaskFile) hasTaskFile = true;
        for (const task of entry.tasks || []) {
          tasks.push({ ...task, projectPath: p, groupLabel: multi ? h().pathBasename(p) : null });
        }
      }
      return { id: project.id, projectPath: project.root, projectPaths: unique, tasks, taskError, hasTaskFile };
    },

    runningTasksFor(project: PProject): number {
      return h()
        .taskPseudoProject(project)
        .tasks.filter((t) => t.run?.running).length;
    },
  };
}

function launchHelpers(env: HelpersEnv, h: () => Pick<Peers, 'launchTargetFor'>) {
  return {
    /** The header's Schedules button: a count of the project's scheduled tasks, tinted while any is on. */
    scheduleButtonHtml(project: PProject, id: string, small = false): string {
      const schedules = typeof env.schedulesForProject === 'function' ? env.schedulesForProject(project) : [];
      const on = schedules.filter((s) => s.enabled).length;
      const cls = schedules.length ? (on ? ' has-schedules' : ' has-schedules all-off') : '';
      return `<button type="button" class="ws-btn${small ? ' ws-btn--sm' : ''} ws-schedule-btn${cls}" id="${id}" title="${schedules.length ? `${schedules.length} scheduled task${schedules.length === 1 ? '' : 's'}` : 'New scheduled task'}">${present(env.PICONS.clock, 'clock icon')(small ? 11 : 12)}<span>Schedules</span><span class="ws-badge" ${schedules.length ? '' : 'style="display:none"'}>${schedules.length || ''}</span></button>`;
    },

    /** A track's +: straight to its CLI when it has one, else the shared Project View menu. */
    async launchFromTrack(project: PProject, track: PTrack | null, anchor: Element | null): Promise<void> {
      const target = h().launchTargetFor(project, track);
      if (track?.cli) {
        const options = await env.resolveDefaultSessionOptions(target);
        options.runtime = track.cli;
        env.launchNewSession(target, options);
        return;
      }
      env.showNewSessionMenu(project, track, anchor);
    },
  };
}

function identityHelpers(env: HelpersEnv, h: () => Pick<Peers, 'projectHue' | 'projectInitials' | 'markHtml'>) {
  return {
    // --- Identity ---

    projectHue(id: unknown): number {
      let hue = 0;
      for (let i = 0; i < String(id).length; i++) hue = (hue * 31 + String(id).charCodeAt(i)) >>> 0;
      return hue % 360;
    },

    projectInitials(name: unknown): string {
      // Only words that start with a letter or digit count, so "Organization & SSO"
      // is OS and not O&. Hyphens and underscores separate words too.
      const words = String(name || '')
        .trim()
        .split(/[\s_-]+/)
        .filter((w) => /^[\p{L}\p{N}]/u.test(w));
      const [first, second] = words;
      if (first === undefined) return '?';
      if (second === undefined) return first.slice(0, 2).toUpperCase();
      return (first.charAt(0) + second.charAt(0)).toUpperCase();
    },

    /** The project's square: its own picture, else its initials on its own colour. */
    markHtml(project: PProject, size = 28, extraClass = ''): string {
      // Not draggable: a drag on the row moves the project, not its picture.
      if (project.iconUrl) {
        return `<span class="proj-mark proj-mark--icon ${extraClass}" style="width:${size}px;height:${size}px;"><img src="${escapeAttr(project.iconUrl)}" alt="" draggable="false"></span>`;
      }
      const hue = h().projectHue(project.id);
      const fontSize = Math.round(size * 0.4);
      return `<span class="proj-mark ${extraClass}" style="width:${size}px;height:${size}px;font-size:${fontSize}px;background:hsla(${hue},70%,60%,0.18);color:hsl(${hue},80%,72%);">${escapeHtml(h().projectInitials(project.name))}</span>`;
    },

    /**
     * The sidebar's square, as a button: a click picks the project's picture, and
     * a camera shows in its corner under the pointer.
     */
    markButtonHtml(project: PProject, size = 28): string {
      return `<button type="button" class="proj-mark-btn" title="Change the project's icon" aria-label="Change the icon of ${escapeAttr(project.name)}">${h().markHtml(project, size)}<span class="proj-mark-camera" aria-hidden="true">${present(env.PICONS.camera, 'camera icon')(10)}</span></button>`;
    },
  };
}

function labelHelpers(env: HelpersEnv, h: () => Pick<Peers, 'projectHue' | 'trackColors'>) {
  return {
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

    /**
     * One color per track, spread around the wheel from the project's own hue so
     * two tracks in a project never share one. General is grey.
     */
    trackColors(project: TracksOf, track: PTrack | null | undefined): TrackColors {
      if (!track) return { fg: '#9090a8', bg: 'rgba(255,255,255,0.08)' };
      const index = Math.max(
        0,
        (project.tracks || []).findIndex((t) => t.id === track.id),
      );
      const hue = Math.round((h().projectHue(project.id) + 40 + index * 137.5) % 360);
      return { fg: `hsl(${hue},78%,72%)`, bg: `hsla(${hue},70%,60%,0.16)` };
    },

    trackTagHtml(project: TracksOf, track: PTrack | null | undefined): string {
      const c = h().trackColors(project, track);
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
    toggleArchiveSession(session: PSession): Promise<void> {
      return toggleSessionArchive(session, env);
    },
  };
}

function rowHelpers(env: HelpersEnv, rowViews: () => SessionRowViewsOf, hover: HoverPreview) {
  return {
    /** The closed-by-default "Archived · N" section: a hairline, a toggle line, and the dimmed rows when open. */
    buildArchivedSection(project: PProject, sessions: PSession[], key: string, { showTrack, rowClass }: { showTrack: boolean; rowClass: string }): HTMLElement {
      // The section element is the root of its React parts (its toggle and rows), so they work wherever it is put.
      const wrap = document.createElement('div');
      wrap.className = 'archived-sec';
      const views = rowViews();
      // The rows' state is read here, once each in order, as the rows were built.
      const rowModels = env.projectsUi.archivedOpen[key] ? sessions.map((s) => views.sessionRowModel(project, s, { showTrack, className: rowClass })) : [];
      mountIsland(wrap, createElement(views.ArchivedSectionParts, { project, sessions, sectionKey: key, options: { showTrack, rowClass }, rowModels }), { sync: true });
      return wrap;
    },

    /**
     * The J row: title over one meta line (dot, track label, CLI, age, size). The row element is
     * the root of its React parts (SessionRowParts, session-row.tsx), so its buttons work wherever
     * the caller puts it; the row's own click and context menu are its handlers, as before.
     */
    buildSessionRow(project: Parameters<SessionRowViewsOf['sessionRowModel']>[0], session: PSession, { showTrack = true, className = 'pane-session', hoverPreview = false }: SessionRowOptions = {}): HTMLElement {
      const views = rowViews();
      const id = session.sessionId;
      const model = views.sessionRowModel(project, session, { showTrack, className });
      const row = document.createElement('div');
      row.className = model.className;
      row.dataset.sessionId = id;
      mountIsland(row, createElement(views.SessionRowParts, { model, handlers: views.sessionRowHandlers(session, model, hoverPreview) }), { sync: true });
      // After the root's listeners: a button that stopped the click (React) keeps it from the row.
      row.onclick = (e) => {
        const click: { cancelBubble: boolean } = e;
        if (click.cancelBubble) return;
        if (hoverPreview) hover.hideSessionHoverPreview(id);
        env.selectSession(session);
      };
      row.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (hoverPreview) hover.hideSessionHoverPreview(id);
        env.showContextMenu(env.sessionMenuItems(session), { x: e.clientX, y: e.clientY });
      };
      if (hoverPreview) hover.attachSessionHoverPreview(row, session);
      return row;
    },
  };
}

function paintHelpers(env: HelpersEnv, h: () => Pick<Peers, 'groupState' | 'projectSessionsAll' | 'applyProjectDotState' | 'stateDot' | 'sessionTabState'>) {
  return {
    /** A row's star: outlined, or filled in the session's own tint when pinned. */
    paintPaneStar(pin: HTMLElement, session: PSession): void {
      const pinned = !!session.starred;
      pin.classList.toggle('pinned', pinned);
      pin.title = pinned ? 'Unpin session' : 'Pin session';
      pin.setAttribute('aria-label', pin.title);
      pin.setAttribute('aria-pressed', String(pinned));
      const color = pinned ? env.sessionStarColor(session) : '';
      // In the theme's terms; the row draws it again at a theme change (SessionRowParts).
      paneStarColors.set(pin, color);
      pin.style.color = color ? String(currentPainter().style({ color }).color) : '';
      pin.innerHTML = env.starIconSvg(pinned, 13);
    },

    updateProjectHeaderStatus(project: PProject): void {
      // The dot has a slot of its own: the title line also holds the header's buttons. A header React draws has its dot drawn by React (HeaderStatusDot, on bumpSessionRowStatus): one taken away or added here fails the next draw.
      const projectViewer = viewer();
      const titleLine = projectViewer?.querySelector('.ws-title-status') || projectViewer?.querySelector('.ws-title-line');
      if (!titleLine) return;
      const state = h().groupState(h().projectSessionsAll(project));
      const dot = titleLine.querySelector<HTMLElement>('.proj-dot--lg');
      if (isReactOwned(titleLine)) {
        /* drawn by React */
      } else if (!state) dot?.remove();
      else if (dot) h().applyProjectDotState(dot, state);
      else titleLine.insertAdjacentHTML('beforeend', h().stateDot(state, 'proj-dot--lg'));
      const tabDot = present(projectViewer, 'project viewer').querySelector<HTMLElement>('.ws-tab[data-tab="session"] .proj-dot');
      if (tabDot) h().applyProjectDotState(tabDot, h().sessionTabState(project));
    },
  };
}

export type ProjectHelpers = ReturnType<typeof navigationHelpers> &
  ReturnType<typeof sessionStateHelpers> &
  ReturnType<typeof treeHelpers> &
  ReturnType<typeof folderHelpers> &
  ReturnType<typeof treeEditHelpers> &
  ReturnType<typeof taskHelpers> &
  ReturnType<typeof launchHelpers> &
  ReturnType<typeof identityHelpers> &
  ReturnType<typeof labelHelpers> &
  ReturnType<typeof rowHelpers> &
  ReturnType<typeof paintHelpers> &
  ReturnType<typeof statusHelpers> &
  ReturnType<typeof activityHelpers> &
  ReturnType<typeof dotUpdateHelpers>;

export function createProjectHelpers(env: HelpersEnv, launches: SessionLaunches = createSessionLaunches(env), hover: HoverPreview = createHoverPreview(env)): ProjectHelpers {
  let views: SessionRowViewsOf | null = null;
  // Made on first use: they close over `made`, complete by then.
  const rowViews = (): SessionRowViewsOf => (views ??= createSessionRowViews(env, made, launches, hover));
  // The groups call each other through `h()`, once all of them are made.
  const h = (): ProjectHelpers => made;
  const made: ProjectHelpers = {
    ...navigationHelpers(env, h),
    ...sessionStateHelpers(env, h),
    ...treeHelpers(env, h),
    ...folderHelpers(env, h),
    ...treeEditHelpers(env),
    ...taskHelpers(env, h),
    ...launchHelpers(env, h),
    ...identityHelpers(env, h),
    ...labelHelpers(env, h),
    ...rowHelpers(env, rowViews, hover),
    ...paintHelpers(env, h),
    ...activityHelpers(env, h),
    ...statusHelpers(env, h),
    ...dotUpdateHelpers(env, h, batchListUpdates),
  };
  rowViewsOf.set(made, rowViews);
  return made;
}

const rowViewsOf = new WeakMap<object, () => SessionRowViewsOf>();
/** The session row and archived section components of `helpers` (React, session-row.tsx). */
export function sessionRowViewsOf(helpers: ProjectHelpers): SessionRowViewsOf {
  return present(rowViewsOf.get(helpers), 'row views')();
}
