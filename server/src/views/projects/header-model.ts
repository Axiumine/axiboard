// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the line over a project's views says, as the desktop's project header: its mark and name, whether it is active,
// snoozed or done, what its sessions do, its folders with their branches, then its "+ folder", Note, Tasks, Schedules and
// New session buttons. Where the line is narrow, the buttons with nothing to say go first.
import { baseName } from '@axiboard/shared/overview/paths';
import type { Project, ProjectFolder } from '@axiboard/shared/remote/dto';
import type { FolderGit } from '@axiboard/shared/remote/dto-git';
import type { ShownState } from '@axiboard/shared/session-rows';
import { projectSnoozed } from '@axiboard/shared/snooze';
import { fitParts, type Part } from '../../ui/fit-parts';
import { plainText } from '../../ui/plain-text';
import { STATE_MARKS } from '../../ui/sidebar-model';
import type { Tone } from '../../ui/tone';
import { folderBranch } from './folder-git';

interface Status {
  readonly text: string;
  readonly tone: Tone;
}

export function statusOf(project: Pick<Project, 'status' | 'snoozedUntil'>, now: number, attention: boolean): Status {
  if (project.status === 'done') return { text: 'Done', tone: 'muted' };
  return projectSnoozed(project, now, attention) ? { text: 'Snoozed', tone: 'info' } : { text: 'Active', tone: 'ok' };
}

export interface HeaderFacts {
  /** Its mark as text; '' where its picture is drawn. */
  readonly mark: string;
  readonly name: string;
  readonly status: Status;
  readonly state: ShownState;
  readonly folders: readonly ProjectFolder[];
  readonly git: Readonly<Partial<Record<string, FolderGit>>>;
  readonly hasNote: boolean;
  readonly tasks: number;
  readonly schedules: number;
}

function folderPart(folder: ProjectFolder, git: FolderGit | undefined, at: number): Part {
  const name = baseName(folder.path);
  const branch = folderBranch(folder, git);
  const text = branch ? `${name} · ${branch}` : name;
  // The later folders go first where the line is narrow.
  return { id: `folder:${folder.path}`, text: folder.mode === 'worktree' ? `⎇ ${text}` : text, short: name, keep: 40 - at, tone: 'muted' };
}

function stateParts(state: ShownState): Part[] {
  const { mark, words, tone } = STATE_MARKS[state];
  return state === 'idle' ? [] : [{ id: 'state', text: `${mark} ${words}`, short: mark, keep: 70, tone }];
}

/** The note has a dot when something is written in it, as the desktop's button. */
function notePart(hasNote: boolean): Part {
  return hasNote ? { id: 'note', text: '✎ Note ●', short: '✎●', keep: 60 } : { id: 'note', text: '✎ Note', short: '✎', keep: 9 };
}

function tasksPart(tasks: number): Part {
  // A gear alone reads as settings: short, it is the word.
  if (!tasks) return { id: 'tasks', text: '⚙ Tasks', short: 'Tasks', keep: 8 };
  return { id: 'tasks', text: `⚙ ${tasks} task${tasks === 1 ? '' : 's'}`, short: `⚙${tasks}`, keep: 85, tone: 'ok' };
}

function schedulesPart(schedules: number): Part {
  return schedules ? { id: 'schedules', text: `◷ ${schedules}`, keep: 50 } : { id: 'schedules', text: '◷ Schedules', short: '◷', keep: 7 };
}

export function headerParts(facts: HeaderFacts, room: number): Part[] {
  const { mark, name, status, folders, git } = facts;
  const parts: Part[] = [
    { id: 'name', text: mark ? `[${mark}] ${name}` : name, keep: 99, tone: 'text' },
    { id: 'status', ...status, keep: 80 },
    ...stateParts(facts.state),
    ...folders.map((folder, at) => folderPart(folder, git[folder.path], at)),
    { id: 'add-folder', text: '+ folder', keep: 10 },
    notePart(facts.hasNote),
    tasksPart(facts.tasks),
    schedulesPart(facts.schedules),
    { id: 'new', text: '+ New session', short: '+ New', keep: 20 },
  ];
  // Folder and branch names are others' text.
  return fitParts(
    parts.map((part) => ({ ...part, text: plainText(part.text), short: part.short === undefined ? undefined : plainText(part.short) })),
    room,
  );
}
