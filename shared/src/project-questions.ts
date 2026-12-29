// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's settings as the desktop builds them (projects-view.js): the choices of where sessions start and with which
// CLI, what each folder says, and the questions asked before a folder, a track or the whole project goes. The phone app
// and Axiboard Server read it.

import type { Project, ProjectFolder, Schedule, Track } from './remote/dto';
import type { FolderGit } from './remote/dto-git';

type Choice = { key: string; label: string };

const basename = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() || path;

/**
 * "Sessions start in": the default first ('' clears the choice), then any
 * extra choices, the attached folders, and the current folder if it is none
 * of those.
 */
function cwdChoices(project: Pick<Project, 'folders'>, current: string | null | undefined, firstLabel: string, extra: Choice[] = []): Choice[] {
  const choices: Choice[] = [{ key: '', label: firstLabel }, ...extra];
  for (const folder of project.folders) {
    if (!choices.some((c) => c.key === folder.path)) choices.push({ key: folder.path, label: basename(folder.path) });
  }
  if (current && !choices.some((c) => c.key === current)) choices.push({ key: current, label: current });
  return choices;
}

/** The project's own "Sessions start in". */
function projectCwdChoices(project: Pick<Project, 'root' | 'folders' | 'defaultCwd'>): Choice[] {
  return cwdChoices(project, project.defaultCwd, `Project folder (${basename(project.root)})`);
}

/** A track's: the project's default, or the project folder itself when the default is elsewhere. */
function trackCwdChoices(project: Pick<Project, 'root' | 'folders' | 'defaultCwd'>, track: Pick<Track, 'cwd'>): Choice[] {
  const inherited = project.defaultCwd || project.root;
  return cwdChoices(project, track.cwd, `Project default (${basename(inherited)})`, project.defaultCwd ? [{ key: project.root, label: `Project folder (${basename(project.root)})` }] : []);
}

/** The CLI a track's new sessions use: none (ask each time), the enabled ones, and the current one if it is gone. */
function cliChoices(harnesses: { id: string; label: string; enabled?: boolean }[] | undefined, current: string | null | undefined): Choice[] {
  const list = (harnesses || []).filter((h) => h.enabled !== false);
  const choices: Choice[] = [{ key: '', label: 'Ask each time' }, ...(list.length ? list : [{ id: 'claude', label: 'Claude' }]).map((h) => ({ key: h.id, label: h.label }))];
  if (current && !choices.some((c) => c.key === current)) choices.push({ key: current, label: current });
  return choices;
}

/** The branch a project's worktrees use, or null when each names its own. */
function projectBranchName(project: Pick<Project, 'sharedBranch' | 'branchName' | 'slug'>): string | null {
  return project.sharedBranch === false ? null : project.branchName || project.slug || null;
}

function branchHelp(shared: boolean): string {
  return shared ? 'Every new worktree checks out this branch.' : 'Each worktree names its own branch when you attach it.';
}

/** A folder's line: its branch and whether it is modified, then where it came from or lives. */
function folderDetail(folder: ProjectFolder, git: FolderGit | null | undefined): string {
  const dirty = git?.git && git.dirty ? ' · modified' : '';
  if (folder.mode === 'worktree') return `on ${folder.branch || ''}${dirty} · from ${folder.sourcePath || ''}`;
  return git?.git ? `on ${git.branch}${dirty} · ${folder.path}` : folder.path;
}

type RunningWork = {
  sessions: { sessionId: string; title: string; busy: boolean }[];
  tasks: { projectPath: string; label: string }[];
};

/** Running sessions (mid-turn ones marked) and tasks, one line each. */
function runningWorkLines(running: RunningWork): string[] {
  return [...running.sessions.map((s) => (s.busy ? `${s.title} · working` : s.title)), ...running.tasks.map((t) => t.label)];
}

/** Mid-turn sessions are called out, since stopping those interrupts work in progress. */
function busyNote(running: RunningWork): string {
  const n = running.sessions.filter((s) => s.busy).length;
  if (!n) return '';
  const who = n === 1 ? 'session is' : 'sessions are';
  return `${n} ${who} mid-turn; stopping interrupts work in progress.`;
}

type DoneWorktree = { path: string; branch: string; dirty: boolean };

/** A short list for a dialog, capped at `max` lines. */
function listLines(lines: string[], max = 8): string {
  const shown = lines.slice(0, max).map((line) => `• ${line}`);
  if (lines.length > max) shown.push(`+ ${lines.length - max} more`);
  return shown.join('\n');
}

type DoneQuestion = { title: string; message: string; deleteLabel: string | null };

function worktreeLine({ path, branch, dirty }: DoneWorktree): string {
  const parts = [basename(path), branch, dirty ? 'uncommitted changes' : ''];
  return parts.filter(Boolean).join(' · ');
}

/** What deleting would lose, when some worktrees have changes. */
function dirtyNote(worktrees: DoneWorktree[]): string {
  const dirty = worktrees.filter((w) => w.dirty).length;
  if (!dirty) return '';
  if (dirty === 1 && worktrees.length === 1) return 'It has uncommitted changes. Deleting loses them.';
  const verb = dirty === 1 ? 'has' : 'have';
  return `${dirty} of them ${verb} uncommitted changes. Deleting loses them.`;
}

/** What the question says of the worktrees. */
function worktreePart(worktrees: DoneWorktree[]): string {
  const one = worktrees.length === 1;
  const heading = one ? 'Worktree' : `${worktrees.length} worktrees`;
  const them = one ? 'it' : 'them';
  const folders = one ? 'this folder' : 'these folders';
  const keep = `Keep ${them} on disk to pick up where you left off, or delete ${folders}: branches and their commits stay.`;
  return [`${heading}:\n${listLines(worktrees.map(worktreeLine))}`, keep, dirtyNote(worktrees)].filter(Boolean).join('\n');
}

/**
 * The one question before a project is marked done, as the desktop's dialog
 * asks it: what stops, what pauses, and the worktrees that can stay or go.
 * Null when there is nothing to ask about.
 */
function markDoneQuestion(project: Pick<Project, 'name'>, { running, schedules, worktrees }: { running: RunningWork; schedules: Pick<Schedule, 'name'>[]; worktrees: DoneWorktree[] }): DoneQuestion | null {
  const stopLines = runningWorkLines(running);
  if (!stopLines.length && !schedules.length && !worktrees.length) return null;
  const parts = ['It moves to the Done list. Reopen it any time.'];
  if (stopLines.length) parts.push(['Stops now:', busyNote(running), listLines(stopLines)].filter(Boolean).join('\n'));
  if (schedules.length) parts.push(`Pauses until reopened:\n${listLines(schedules.map((s) => s.name))}`);
  if (worktrees.length) parts.push(worktreePart(worktrees));
  const plural = worktrees.length === 1 ? 'worktree' : 'worktrees';
  return { title: `Mark ${project.name} as done?`, message: parts.join('\n\n'), deleteLabel: worktrees.length ? `Mark as done and delete ${plural}` : null };
}

/** The question before a track is marked done, when it would pause some of its schedules; null otherwise. */
function trackDoneQuestion(track: Pick<Track, 'id' | 'name'>, schedules: Pick<Schedule, 'trackId' | 'enabled'>[]): string | null {
  const paused = schedules.filter((s) => s.trackId === track.id && s.enabled).length;
  if (!paused) return null;
  return `${paused} scheduled task${paused === 1 ? '' : 's'} in it will pause until the track is reopened.`;
}

// A project is removed only once this word is typed (as on the desktop), so it is never one tap away.
const REMOVE_PROJECT_WORD = 'delete';

/** Whether what was typed confirms a removal: the word, in any case, spaces around it ignored. */
function isRemoveProjectWord(value: string | null | undefined): boolean {
  return (value ?? '').trim().toLowerCase() === REMOVE_PROJECT_WORD;
}

/** What removing a project says: the folder, the sessions and the plan, in files, stay; what the computer's database has of it goes. */
function removeProjectQuestion(project: Pick<Project, 'name' | 'root'>): { title: string; message: string } {
  return {
    title: `Remove ${project.name} from Axiboard?`,
    message: `The folder ${project.root} and all its sessions stay on disk, and the plan is saved there in files. What Axiboard keeps of the project is deleted: its tracks and schedules, the activity of its agents and the jobs of its software factory.\n\nType ${REMOVE_PROJECT_WORD} to confirm.`,
  };
}

/** What detaching a folder says: a worktree's checkout can go too, its branch stays. */
function detachQuestion(project: Pick<Project, 'name'>, folder: ProjectFolder): { title: string; message: string } {
  const isWorktree = folder.mode === 'worktree';
  const lines = [isWorktree ? 'New sessions of the project stop working in it.' : 'New sessions of the project stop working in it. Nothing on disk changes.', folder.path];
  if (isWorktree) lines.push(folder.branch ? `If you delete the checkout too, the branch ${folder.branch} and its commits stay.` : 'If you delete the checkout too, its branch and commits stay.');
  return { title: `Detach ${basename(folder.path)} from ${project.name}?`, message: lines.join('\n\n') };
}

export { cwdChoices, projectCwdChoices, trackCwdChoices, cliChoices, projectBranchName, branchHelp, folderDetail, runningWorkLines, busyNote, listLines, markDoneQuestion, trackDoneQuestion, REMOVE_PROJECT_WORD, isRemoveProjectWord, removeProjectQuestion, detachQuestion };
export type { Choice, RunningWork, DoneWorktree, FolderGit };
