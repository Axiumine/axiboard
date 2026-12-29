// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor of a task needs before it draws its form.
import type { Project, Schedule } from '@axiboard/shared/remote/dto';
import type { Harness } from '@axiboard/shared/remote/dto-files';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Choice, ViewTarget } from '../../ui/contract';
import { readSchedules } from './schedules-data';

export interface EditorData {
  readonly existing: Schedule | undefined;
  /** The project of the task, and none for one outside a project. */
  readonly project: Project | undefined;
  readonly cwd: string | undefined;
  readonly harnesses: readonly Harness[];
}

export async function readEditor(link: Link, target: ViewTarget): Promise<EditorData> {
  const [{ schedules, projects }, harnesses] = await Promise.all([readSchedules(link), act(link, 'get-harnesses')]);
  const { id, cwd } = target.focusOn ?? {};
  const existing = schedules.find((schedule) => schedule.id === id);
  if (id && !existing) throw new Error('This scheduled task is gone.');
  const projectId = existing ? existing.projectId : target.projectId;
  return { existing, project: projects.find((project) => project.id === projectId), cwd: existing?.cwd ?? cwd, harnesses };
}

/** The project folder and its tracks that are still open, or the one the task is in. */
export function placeChoices({ project, existing }: EditorData): Choice[] {
  const tracks = (project?.tracks ?? []).filter((track) => track.status !== 'done' || track.id === existing?.trackId);
  return project && tracks.length ? [{ id: '', title: project.name }, ...tracks.map((track) => ({ id: track.id, title: track.name }))] : [];
}

export const cliChoices = ({ harnesses }: EditorData): Choice[] => [{ id: '', title: 'Default' }, ...harnesses.filter((one) => one.enabled).map((one) => ({ id: one.id, title: one.label }))];
