// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How many tasks and servers run in each project, in its own folder and the attached ones: the mark on the project's
// rows and header, as the desktop's.
import type { Project } from '@axiboard/shared/remote/dto';
import type { ComputerResult } from '../link/computer-methods';
import { useLoaded } from './hooks';

type Folders = Pick<Project, 'id' | 'root' | 'folders'>;

const pathsOf = ({ root, folders }: Folders): string[] => [root, ...folders.map((folder) => folder.path)];

/** By project id: none for a project with nothing running. */
export function useRunningTasks(projects: readonly Folders[]): ReadonlyMap<string, number> {
  const paths = [...new Set(projects.flatMap(pathsOf))];
  const loaded = useLoaded(`tasks:${paths.join('\n')}`, async (link): Promise<ComputerResult<'list-tasks-for-projects'>> => (paths.length ? await link.computer('list-tasks-for-projects', paths) : {}), ['task-state-changed', 'project-tasks-changed']);
  const listed = new Map(Object.entries(loaded.data ?? {}));
  const running = (path: string): number => (listed.get(path)?.tasks ?? []).filter((task) => task.run?.running).length;
  const counts = projects.map((project): [string, number] => [project.id, [...new Set(pathsOf(project))].reduce((sum, path) => sum + running(path), 0)]);
  return new Map(counts.filter(([, count]) => count > 0));
}
