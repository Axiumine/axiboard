// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project flows of the former projects-view.js (promptNewTrack ... removeProjectFlow),
// typed: tracks, rename, attach and detach a folder, delete a track, the running-work
// helpers, stop all, mark done, snooze and remove a project. Same window.api calls,
// alerts and confirms, same order. What they read from the other classic scripts comes
// through a FlowsEnv (flows-env.ts), and the dialogs through FlowDialogs
// (flows-dialogs.tsx). The functions call each other through the returned object,
// as the legacy ones did through the page's globals, so a test can replace one.
import { escapeHtml } from '../../ui/utils';
import { dialogListHtml } from '../worktrees/worktrees-dialogs';
import {
  nextWakeDelayMs, projectSnoozed, resolveSnoozePresets, snoozeWakeDescription, toLocalInputValue,
} from '../../../../shared/src/snooze';
import { flowDialogs } from './flows-dialogs';
import type { FlowDialogs, MarkDoneWorktree } from './flows-dialogs';
import type {
  FlowFolder, FlowProject, FlowSchedule, FlowSession, FlowTrack, FlowsEnv, RunningWork,
} from './flows-env';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { listenOnThisWindow } from '../sidebar/owner-document';

/** A row of a context menu, as showContextMenu takes it. */
export interface FlowMenuItem {
  label?: string;
  icon?: string;
  hint?: string;
  disabled?: boolean;
  sep?: boolean;
  submenu?: FlowMenuItem[];
  onClick?: () => unknown;
}

/** A project's worktree with whether git reports uncommitted changes now. */
export interface WorktreeState extends MarkDoneWorktree {
  path: string;
  branch: string;
  dirty: boolean;
}

/** What a preload call answers: the members the flows read. */
interface ApiResult {
  error?: string;
  dirty?: boolean;
  sessionIds?: string[];
  formerTrackName?: string | null;
  byPath?: Record<string, { git?: boolean; dirty?: boolean } | undefined>;
}

/** A project's snooze, remove and flow functions, by their legacy global names. */
export interface ProjectFlows {
  promptNewTrack(project: FlowProject): Promise<void>;
  renameProjectFlow(project: FlowProject): Promise<void>;
  renameTrackFlow(project: FlowProject, track: FlowTrack): Promise<void>;
  renameSessionFlow(session: FlowSession): Promise<void>;
  attachFolderFlow(project: FlowProject, mode: string, folderPath?: string | null): Promise<void>;
  confirmDetachFolder(project: FlowProject, folder: FlowFolder): Promise<{ removeWorktree: boolean } | null>;
  detachFolderFlow(project: FlowProject, folder: FlowFolder): Promise<void>;
  deleteTrackFlow(project: FlowProject, track: FlowTrack): Promise<void>;
  projectWorktreesWithState(project: FlowProject): Promise<WorktreeState[]>;
  deleteProjectWorktrees(project: FlowProject, worktrees: readonly WorktreeState[]): Promise<string[]>;
  runningWorkInProject(project: FlowProject): Required<RunningWork>;
  anyRunningWork(running: RunningWork): boolean;
  stopRunningWork(running: RunningWork): Promise<void>;
  runningWorkLines(running: RunningWork): string[];
  busyNote(running: RunningWork): string;
  dialogListHtml(lines: readonly string[], max?: number): string;
  confirmStopWork(project: FlowProject | null | undefined, running: RunningWork, options?: { where?: string }): Promise<boolean>;
  confirmMarkDone(project: FlowProject, info: { running: RunningWork; schedules: readonly FlowSchedule[]; worktrees: readonly WorktreeState[] }): Promise<{ deleteWorktrees: boolean } | null>;
  toggleTrackDone(project: FlowProject, track: FlowTrack, patch: (fields: { status: string }) => unknown): Promise<void>;
  toggleProjectDone(project: FlowProject): Promise<void>;
  stopAllInProject(project: FlowProject): Promise<void>;
  isProjectSnoozed(project: FlowProject): boolean;
  projectSnoozedKey(projects: readonly FlowProject[]): string;
  armProjectWakeTimer(projects: readonly FlowProject[]): void;
  snoozeProject(project: FlowProject, snoozedUntil: string | null): Promise<void>;
  wakeProject(project: FlowProject): Promise<void>;
  pickSnoozeTime(project: FlowProject): Promise<void>;
  snoozeSubmenu(project: FlowProject): FlowMenuItem[];
  snoozeMenuItems(project: FlowProject): FlowMenuItem[];
  projectStatusChip(project: FlowProject): string;
  /** The window's focus repaints the list when a wake time may have passed. */
  installFocusRepaint(): void;
  isRemoveProjectWord(value: unknown): boolean;
  confirmRemoveProject(project: FlowProject): Promise<boolean>;
  removeProjectFlow(project: FlowProject): Promise<void>;
}

/** A project is removed only once "delete" is typed, so it is never one click away. */
export const REMOVE_PROJECT_WORD = 'delete';

export function createProjectFlows(env: FlowsEnv, dialogs: FlowDialogs = flowDialogs): ProjectFlows {
  let projectWakeTimer: number | null = null;
  const answer = (value: unknown): ApiResult | undefined => value as ApiResult | undefined;

  const f: ProjectFlows = {
    async promptNewTrack(project) {
      const name = await env.showPromptDialog({ title: 'New track', label: 'Name', placeholder: 'Build', confirm: 'Create', help: 'A track is one line of work inside the project, with its own sessions. It starts in the project folder unless you change it.' });
      if (!name) return;
      const result = answer(await window.api.createTrack(project.id, { name, cwd: null }));
      if (result?.error) { alertOnTarget(result.error); return; }
      env.loadProjects();
    },

    async renameProjectFlow(project) {
      const name = await env.showPromptDialog({ title: 'Rename project', label: 'Name', value: project.name, confirm: 'Rename', help: 'The folder on disk keeps its name.' });
      if (!name || name === project.name) return;
      const result = answer(await window.api.updateProject(project.id, { name }));
      if (result?.error) { alertOnTarget(result.error); return; }
      env.loadProjects();
    },

    async renameTrackFlow(_project, track) {
      const name = await env.showPromptDialog({ title: 'Rename track', label: 'Name', value: track.name, confirm: 'Rename' });
      if (!name || name === track.name) return;
      const result = answer(await window.api.updateTrack(track.id, { name }));
      if (result?.error) { alertOnTarget(result.error); return; }
      env.loadProjects();
    },

    /**
     * Rename a session, the same as the Sessions tab does inline: the name is
     * stored beside the transcript, and typing the session's own title back
     * clears it, so the title follows the CLI's again.
     */
    async renameSessionFlow(session) {
      const fallback = session.aiTitle || session.summary || '';
      const current = session.name || fallback;
      const name = await env.showPromptDialog({ title: 'Rename session', label: 'Name', value: current, confirm: 'Rename' });
      if (!name || name === current) return;
      const nameToSave = name === fallback ? null : name;
      await window.api.renameSession(session.sessionId, nameToSave);
      session.name = nameToSave;
      env.loadProjects();
    },

    async attachFolderFlow(project, mode, folderPath = null) {
      const folder = folderPath || await window.api.browseFolder(env.lastAttachedFolder(project)) as string | null | undefined;
      if (!folder) return;
      let branch: string | null = null;
      if (mode === 'worktree' && !env.projectBranchName(project)) {
        branch = (await env.showPromptDialog({ title: `Branch for ${env.pathBasename(folder)}`, label: 'Branch name', placeholder: project.slug, confirm: 'Attach' })) ?? null;
        if (!branch) return;
      }
      const result = answer(await window.api.attachProjectFolder(project.id, { path: folder, mode, branch }));
      if (result?.error) { alertOnTarget(result.error); return; }
      env.loadProjects();
    },

    /**
     * The one question before a folder leaves a project. A worktree also offers
     * to delete its checkout; keeping it is the default. Cancel changes nothing.
     * Resolves { removeWorktree } to go ahead, or null.
     */
    confirmDetachFolder(project, folder) {
      return dialogs.detachFolder({
        title: `Detach ${env.pathBasename(folder.path)} from ${project.name}?`,
        isWorktree: folder.mode === 'worktree',
        path: folder.path,
        branch: folder.branch,
      });
    },

    async detachFolderFlow(project, folder) {
      const choice = await f.confirmDetachFolder(project, folder);
      if (!choice) return;
      const opts = folder.mode === 'worktree' ? { removeWorktree: choice.removeWorktree } : {};
      let result = answer(await window.api.detachProjectFolder(project.id, folder.path, opts));
      if (result?.dirty && confirmOnTarget(`The worktree has uncommitted changes.\n\n${result.error}\n\nRemove it anyway and lose those changes?`)) {
        result = answer(await window.api.detachProjectFolder(project.id, folder.path, { removeWorktree: true, force: true }));
      }
      if (result?.error) { alertOnTarget(result.error); return; }
      env.loadProjects();
    },

    async deleteTrackFlow(project, track) {
      const choice = await dialogs.deleteTrack({ trackName: track.name, projectName: project.name });
      if (!choice) return;
      const result = answer(await window.api.deleteTrack(track.id, choice));
      if (result?.error) { alertOnTarget(result.error); return; }
      for (const session of env.sessionMap.values()) {
        if (session.trackId !== track.id && !result?.sessionIds?.includes(session.sessionId)) continue;
        session.trackId = null;
        session.formerTrackName = result?.formerTrackName;
        if (choice.archiveSessions) {
          session.archived = 1;
          env.forgetTerminalHistory(session.sessionId);
          if (session.type === 'terminal') env.forgetPersistedTerminalSession(session.sessionId);
        } else if (session.type === 'terminal') env.persistTerminalSession(session);
      }
      if (env.projectsUi.trackByProject[project.id] === track.id) delete env.projectsUi.trackByProject[project.id];
      await env.loadProjects();
    },

    /** A project's worktrees, each marked dirty when git reports uncommitted changes right now. */
    async projectWorktreesWithState(project) {
      const worktrees = (project.folders || []).filter((folder) => folder.mode === 'worktree');
      if (!worktrees.length) return [];
      let byPath: NonNullable<ApiResult['byPath']> = {};
      try { byPath = answer(await window.api.getProjectGitStatus(project.id, { force: true }))?.byPath || {}; } catch { /* the git state is a hint */ }
      return worktrees.map((folder) => ({ path: folder.path, branch: folder.branch || '', dirty: !!(byPath[folder.path]?.git && byPath[folder.path]?.dirty) }));
    },

    /**
     * Delete the checkouts of a finished project's worktrees. Only the ones the
     * dialog showed as having uncommitted changes are forced, so a checkout that
     * picked up changes after the user looked is kept rather than wiped.
     * Resolves the ones that stay, with why.
     */
    async deleteProjectWorktrees(project, worktrees) {
      const kept: string[] = [];
      for (const wt of worktrees) {
        const result = answer(await window.api.detachProjectFolder(project.id, wt.path, { removeWorktree: true, force: wt.dirty }));
        if (result?.error) kept.push(`${wt.path}\n  ${result.dirty ? 'It has uncommitted changes.' : result.error}`);
      }
      return kept;
    },

    /**
     * What is still alive in a project: its running sessions, and the tasks
     * running in any folder it works in. Marking a project done stops both, so
     * the user is asked first.
     */
    runningWorkInProject(project) {
      const sessions = env.projectSessionsAll(project).filter((s) => env.isSessionRunning(s.sessionId));
      const pseudo = typeof env.taskPseudoProject === 'function' ? env.taskPseudoProject(project) : null;
      const tasks = (pseudo?.tasks || []).filter((t) => t.run?.running);
      // Mid-turn sessions are the ones where stopping interrupts real work, so
      // they are called out separately from ones merely sitting at a prompt.
      const busy = sessions.filter((s) => typeof env.sessionBusyState !== 'undefined' && env.sessionBusyState.get(s.sessionId) === true);
      return { sessions, tasks, busy };
    },

    anyRunningWork(running) {
      return running.sessions.length > 0 || running.tasks.length > 0;
    },

    /** Stop every running session and task in one project. */
    async stopRunningWork(running) {
      for (const session of running.sessions) {
        try { await window.api.stopSession(session.sessionId); } catch { /* already gone */ }
        env.activePtyIds.delete(session.sessionId);
      }
      for (const task of running.tasks) {
        try { await window.api.stopTask(task.projectPath, task.label); } catch { /* already gone */ }
      }
      env.pollActiveSessions();
    },

    /** Running sessions (mid-turn ones marked) and tasks, one line each. */
    runningWorkLines(running) {
      const busyIds = new Set((running.busy || []).map((s) => s.sessionId));
      return [
        ...running.sessions.map((s) => busyIds.has(s.sessionId) ? `${env.sessionTitle(s)}  · working` : env.sessionTitle(s)),
        ...running.tasks.map((t) => t.label),
      ];
    },

    /** Mid-turn sessions are called out, since stopping those interrupts work in progress. */
    busyNote(running) {
      const n = (running.busy || []).length;
      return n ? `${n} session${n === 1 ? ' is' : 's are'} mid-turn; stopping interrupts work in progress.` : '';
    },

    dialogListHtml: (lines, max = 8) => dialogListHtml(lines, max),

    /**
     * Warn before "Stop all" stops a project's running work, or the search bar's
     * Stop the running sessions it shows (`where` says which, e.g. 'matching "api"').
     * Resolves true to go ahead.
     */
    confirmStopWork(project, running, { where = `in ${project?.name}` } = {}) {
      const parts: string[] = [];
      if (running.sessions.length) parts.push(`${running.sessions.length} running session${running.sessions.length === 1 ? '' : 's'}`);
      if (running.tasks.length) parts.push(`${running.tasks.length} running task${running.tasks.length === 1 ? '' : 's'}`);
      return dialogs.stopWork({ title: `Stop ${parts.join(' and ')} ${where}?`, busyNote: f.busyNote(running), lines: f.runningWorkLines(running) });
    },

    /**
     * The one question before a project is marked done: what stops, what pauses,
     * and whether to keep or delete its worktrees. Keep is the default, so a
     * project can be reopened later exactly as it was. Cancel changes nothing.
     * Resolves { deleteWorktrees } to go ahead, or null.
     */
    confirmMarkDone(project, { running, schedules, worktrees }) {
      return dialogs.markDone({
        title: `Mark ${project.name} as done?`,
        stopLines: f.runningWorkLines(running),
        busyNote: f.busyNote(running),
        scheduleNames: schedules.map((s) => s.name as string),
        worktrees,
        worktreeLines: worktrees.map((w) => `${env.pathBasename(w.path)}${w.branch ? ` · ${w.branch}` : ''}${w.dirty ? '  · uncommitted changes' : ''}`),
        shortPath: (path) => env.shortPathLabel(path),
      });
    },

    /**
     * Marking a track done pauses its scheduled tasks until it is reopened; say
     * so before doing it. `patch` is the caller's updateTrack wrapper.
     */
    async toggleTrackDone(project, track, patch) {
      const toDone = track.status !== 'done';
      if (toDone) {
        const paused = env.schedulesForProject(project).filter((s) => s.trackId === track.id && s.enabled);
        if (paused.length && !confirmOnTarget(`Mark “${track.name}” as done?\n\n${paused.length} scheduled task${paused.length === 1 ? '' : 's'} in it will pause until the track is reopened.`)) return;
      }
      await patch({ status: toDone ? 'done' : 'active' });
    },

    /**
     * Reopening is one click. Marking done asks once, and only when there is
     * something to ask about: running work, schedules, or worktrees. Everything
     * is decided in that dialog; nothing happens until the user confirms.
     */
    async toggleProjectDone(project) {
      if (project.status === 'done') {
        const result = answer(await window.api.updateProject(project.id, { status: 'active' }));
        if (result?.error) { alertOnTarget(result.error); return; }
        env.loadProjects();
        return;
      }
      const running = f.runningWorkInProject(project);
      // Schedules do not need stopping — a done project simply stops firing
      // them — but the user should hear that before it happens.
      const schedules = env.schedulesForProject(project).filter((s) => s.enabled);
      const worktrees = await f.projectWorktreesWithState(project);
      let choice: { deleteWorktrees: boolean } | null = { deleteWorktrees: false };
      if (f.anyRunningWork(running) || schedules.length || worktrees.length) {
        choice = await f.confirmMarkDone(project, { running, schedules, worktrees });
        if (!choice) return;
      }
      if (f.anyRunningWork(running)) await f.stopRunningWork(running);
      const result = answer(await window.api.updateProject(project.id, { status: 'done' }));
      if (result?.error) { alertOnTarget(result.error); return; }
      if (choice.deleteWorktrees) {
        const kept = await f.deleteProjectWorktrees(project, worktrees);
        if (kept.length) alertOnTarget(`${project.name} is done, but ${kept.length === 1 ? 'one worktree was' : `${kept.length} worktrees were`} not deleted and ${kept.length === 1 ? 'stays' : 'stay'} on disk:\n\n${kept.join('\n\n')}`);
      }
      env.loadProjects();
    },

    /** Stop every running session and task in a project, after confirming. */
    async stopAllInProject(project) {
      const running = f.runningWorkInProject(project);
      if (!f.anyRunningWork(running)) return;
      if (!await f.confirmStopWork(project, running)) return;
      await f.stopRunningWork(running);
      env.loadProjects();
    },

    // --- Snooze ---
    //
    // Hidden until a wake time; the sessions keep running. The decision is made
    // from the clock at render (see snooze.js), so waking costs nothing and the
    // only timer is the one below, armed at the earliest wake.

    /** Snoozed as the list sees it: the wake time is ahead and no session needs input. */
    isProjectSnoozed(project) {
      return projectSnoozed(project, Date.now(), env.groupState(env.projectSessionsAll(project)) === 'attention');
    },

    projectSnoozedKey(projects) {
      return projects.filter((p) => f.isProjectSnoozed(p)).map((p) => p.id).sort().join('|');
    },

    /**
     * One timer for the whole list, and none while nothing is snoozed. A late
     * timer (a throttled background window, a laptop asleep past the hour) only
     * delays the repaint: focus and the session poll compare against the clock
     * too, so the list catches up on its own.
     */
    armProjectWakeTimer(projects) {
      if (projectWakeTimer) { window.clearTimeout(projectWakeTimer); projectWakeTimer = null; }
      const delay = nextWakeDelayMs([...projects], Date.now());
      if (delay === null) return;
      projectWakeTimer = window.setTimeout(() => { projectWakeTimer = null; env.renderProjectList(); }, delay);
    },

    async snoozeProject(project, snoozedUntil) {
      const result = answer(await window.api.updateProject(project.id, { snoozedUntil }));
      if (result?.error) { alertOnTarget(result.error); return; }
      // Out of sight means the page too: snoozing the open project closes it.
      // The shelf itself is left as the user set it; it starts collapsed.
      if (snoozedUntil && env.projectsUi.selectedProjectId === project.id) {
        env.projectsUi.selectedProjectId = null;
        env.saveProjectsUi();
        env.leaveProjectViews();
        env.placeholder.style.display = '';
      }
      env.loadProjects();
    },

    wakeProject(project) {
      return f.snoozeProject(project, null);
    },

    async pickSnoozeTime(project) {
      const now = new Date();
      const suggested = new Date(now.getTime() + 60 * 60 * 1000);
      suggested.setMinutes(0, 0, 0);
      const value = await env.showPromptDialog({
        title: `Snooze ${project.name}`, label: 'Wake up at', confirm: 'Snooze',
        type: 'datetime-local', value: toLocalInputValue(suggested), min: toLocalInputValue(now),
        help: 'The project moves to the Snoozed shelf until then. Its sessions keep running.',
      });
      if (!value) return;
      const wake = new Date(value);
      if (!Number.isFinite(wake.getTime()) || wake.getTime() <= Date.now()) { alertOnTarget('Pick a time in the future.'); return; }
      void f.snoozeProject(project, wake.toISOString());
    },

    snoozeSubmenu(project) {
      const items: FlowMenuItem[] = resolveSnoozePresets(new Date()).map((p) => ({ label: p.label, hint: p.whenLabel, onClick: () => f.snoozeProject(project, p.snoozedUntil) }));
      items.push({ sep: true }, { label: 'Pick a time…', onClick: () => f.pickSnoozeTime(project) });
      return items;
    },

    /** The snooze rows of a project menu. A finished project has none; one that needs input cannot hide. */
    snoozeMenuItems(project) {
      if (project.status === 'done') return [];
      if (env.groupState(env.projectSessionsAll(project)) === 'attention') {
        return [{ label: 'Snooze', icon: env.PICONS.clock(14), disabled: true, hint: 'needs input' }];
      }
      if (f.isProjectSnoozed(project)) {
        return [
          { label: 'Wake now', icon: env.PICONS.clock(14), hint: `wakes ${snoozeWakeDescription(project.snoozedUntil as string)}`, onClick: () => f.wakeProject(project) },
          { label: 'Snooze again', icon: env.PICONS.clock(14), submenu: f.snoozeSubmenu(project) },
        ];
      }
      return [{ label: 'Snooze', icon: env.PICONS.clock(14), submenu: f.snoozeSubmenu(project) }];
    },

    projectStatusChip(project) {
      if (project.status === 'done') return '<span class="ws-chip ws-chip--status done">Done</span>';
      if (f.isProjectSnoozed(project)) return `<span class="ws-chip ws-chip--status snoozed" title="Wakes ${escapeHtml(snoozeWakeDescription(project.snoozedUntil as string))}">Snoozed</span>`;
      return '<span class="ws-chip ws-chip--status active">Active</span>';
    },

    // The app can come back from a sleep or a throttled background window after
    // a wake time passed. Focus is the moment the user looks, so repaint then.
    installFocusRepaint() {
      // Installed before the sidebar bridge: this window only, as before.
      listenOnThisWindow('window', 'focus', () => {
        if ((env.currentProjectTree()?.projects || []).some((p) => p.snoozedUntil)) env.renderProjectList();
      });
    },

    /** Whether what was typed confirms a removal: the word, in any case, spaces around it ignored. */
    isRemoveProjectWord(value) {
      return String(value || '').trim().toLowerCase() === REMOVE_PROJECT_WORD;
    },

    /** Ask before a project is removed; resolves true once the user typed the word and confirmed. */
    confirmRemoveProject(project) {
      return new Promise<boolean>((resolve) => {
        let input: HTMLInputElement | null = null;
        const handle = env.gitGraphOpenDialog({
          title: `Remove ${project.name} from Axiboard?`,
          bodyHtml: `<p class="ws-remove-text">The folder <span class="mono">${escapeHtml(project.root || '')}</span> and all its sessions stay on disk. The project's tracks and schedules are removed with it.</p>
        <label class="new-project-label" for="ws-remove-word">Type <strong>${REMOVE_PROJECT_WORD}</strong> to confirm</label>
        <div class="folder-input-row"><input type="text" id="ws-remove-word" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${REMOVE_PROJECT_WORD}" aria-label="Type ${REMOVE_PROJECT_WORD} to confirm"></div>`,
          primaryLabel: 'Remove project',
          primaryDanger: true,
          focusSelector: '#ws-remove-word',
          onSubmit: async () => {
            if (!f.isRemoveProjectWord(input && input.value)) throw new Error(`Type ${REMOVE_PROJECT_WORD} to remove the project.`);
            handle.close();
            resolve(true);
          },
          onCancel: () => resolve(false),
        });
        const field = handle.dialog.querySelector<HTMLInputElement>('#ws-remove-word') as HTMLInputElement;
        input = field;
        const primary = handle.dialog.querySelector<HTMLButtonElement>('.gg-dialog-primary') as HTMLButtonElement;
        const sync = (): void => { primary.disabled = !f.isRemoveProjectWord(field.value); };
        field.addEventListener('input', sync);
        sync();
      });
    },

    async removeProjectFlow(project) {
      if (!(await f.confirmRemoveProject(project))) return;
      const result = answer(await window.api.deleteProject(project.id));
      if (result?.error) { alertOnTarget(result.error); return; }
      env.projectsUi.navigationByProject.delete(project.id);
      if (env.projectsUi.selectedProjectId === project.id) { env.projectsUi.selectedProjectId = null; env.saveProjectsUi(); env.leaveProjectViews(); env.placeholder.style.display = ''; }
      env.loadProjects();
    },
  };
  return f;
}
