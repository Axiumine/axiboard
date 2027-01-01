// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the palette makes that is no view of its own, as the desktop's does: a project, and in the project in front a
// track; a scheduled task, there or wherever it is asked to be.
import type { Project } from '@axiboard/shared/remote/dto';
import type { Command } from '../../ui/palette-model';
import { pickPlace } from '../schedules/schedules-data';
import { newProject } from './new-project';
import { newTrack } from './project-parts';
import type { Deps } from './session-actions';

async function newSchedule({ dialogs, navigation }: Deps, projects: readonly Project[], project: Project | undefined): Promise<void> {
  const place = project ? { projectId: project.id } : await pickPlace(dialogs, projects);
  if (place) navigation.open(place.projectId ? 'schedules.edit-project' : 'schedules.edit', place);
}

export function makeCommands(deps: Deps, projects: readonly Project[], projectId: string | undefined): Command[] {
  const project = projects.find((one) => one.id === projectId);
  const track = project ? [{ id: 'new-track', label: 'New track…', group: 'Project', run: () => void newTrack(deps, project) }] : [];
  const schedule = deps.link.has('list-schedules') ? [{ id: 'new-schedule', label: 'New scheduled task…', group: 'Project', run: () => void newSchedule(deps, projects, project) }] : [];
  return [{ id: 'new-project', label: 'New project…', group: 'Axiboard', run: () => void newProject(deps) }, ...track, ...schedule];
}
