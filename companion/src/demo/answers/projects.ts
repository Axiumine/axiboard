// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Project, Schedule } from '@axiboard/shared/remote/dto';

import { demoProject, HOME } from '../sample/projects';
import type { Answers, DemoContext } from '../types';
import type { DemoWorld } from '../world';

// Changes to projects and their scheduled tasks, kept until the demo is left. No task ever runs.

/** The folders of the made-up computer inside `path`, to choose one from. */
function folders(world: DemoWorld, path: string) {
  const inside = new Set<string>();
  for (const root of Object.keys(world.files)) {
    const [name] = root.startsWith(`${path}/`) ? root.slice(path.length + 1).split('/') : [''];
    if (name && !name.startsWith('.')) inside.add(name);
  }
  const parent = path === HOME ? null : path.slice(0, path.lastIndexOf('/'));
  return { path, parent, folders: [...inside].sort().map((name) => ({ name, path: `${path}/${name}` })) };
}

function create({ world, emit }: DemoContext, [spec]: any[]): { project: Project } {
  const id = `demo-project-${++world.seq}`;
  const attached = (spec.folders ?? []).map(({ path }: { path: string }) => ({ path, mode: 'in-place' as const }));
  const project = demoProject(id, spec.name, attached[0]?.path ?? `${HOME}/Axiboard/${id}`, { folders: attached });
  world.projects.push(project);
  emit('projects-changed', 'project');
  return { project };
}

/** Changes one project and tells the lists. */
function change({ world, emit }: DemoContext, id: string, run: (project: Project) => void) {
  const project = world.projects.find((p) => p.id === id);
  if (project) run(project);
  emit('projects-changed', 'project');
  return { ok: !!project };
}

function createSchedule({ world, emit }: DemoContext, [spec]: any[]) {
  const project = world.projects.find((p) => p.id === spec.projectId) ?? world.projects[0];
  const schedule: Schedule = { weekday: null, cron: null, atHour: null, atMinute: null, trackId: null, cwd: null, cli: 'claude', enabled: true, lastRunAt: null, every: 'day', ...spec, id: `demo-schedule-${++world.seq}`, projectId: project.id };
  project.schedules.push(schedule);
  emit('projects-changed', 'project');
  return { ok: true, schedule };
}

function changeSchedule({ world, emit }: DemoContext, id: string, changes: Partial<Schedule> | null) {
  for (const project of world.projects) {
    project.schedules = project.schedules.flatMap((s) => (s.id !== id ? [s] : changes ? [{ ...s, ...changes }] : []));
  }
  emit('projects-changed', 'project');
  return { ok: true };
}

export const PROJECTS: Answers = {
  'list-folders': ({ world }, [path]) => folders(world, path || HOME),
  'create-project': create,
  'update-project': (context, [id, changes]) => change(context, id, (p) => Object.assign(p, changes)),
  'create-schedule': createSchedule,
  'update-schedule': (context, [id, changes]) => changeSchedule(context, id, changes),
  'delete-schedule': (context, [id]) => changeSchedule(context, id, null),
};
