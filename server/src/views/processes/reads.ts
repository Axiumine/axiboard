// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Task Manager and the database views read of the computer, with the methods the phone uses.
import { sessionsById } from '@axiboard/shared/process-usage';
import type { DiskFolderAnswer } from '@axiboard/shared/disk-tree';
import type { GraphUsage } from '@axiboard/shared/graph-groups';
import type { Project, Session } from '@axiboard/shared/remote/dto';
import type { ProcessUsage, ProjectDiskUsage } from '@axiboard/shared/remote/dto-actions';
import type { Link } from '../../link/link';

type Reader = Pick<Link, 'request'>;

/** How often what changes slowly is read, and how often while the computer is measuring it. */
const SLOW_MS = 10000;
const MEASURING_MS = 3000;

export const measureInterval = (measuring: boolean | undefined): number => (measuring ? MEASURING_MS : SLOW_MS);

export const readUsage = (link: Reader): Promise<ProcessUsage> => link.request('get-process-usage');

/** `again` has the computer measure the projects anew. */
export const readProjectDisk = (link: Reader, again = false): Promise<ProjectDiskUsage> => link.request('get-project-disk-usage', again);

export const readGraphs = (link: Reader, again = false): Promise<GraphUsage> => link.request('get-graph-usage', again);

/** Every session by its id, for the titles. */
export const readSessions = async (link: Reader): Promise<ReadonlyMap<string, Session>> => sessionsById(await link.request('get-projects', false));

export const readProjects = async (link: Reader): Promise<readonly Project[]> => (await link.request('get-project-tree', false)).projects;

/** The project that has a folder, as its own or attached to it. */
export const projectIdOf = (projects: readonly Project[], folder: string | null): string | undefined => projects.find((project) => project.root === folder || project.folders.some(({ path }) => path === folder))?.id;

/** How the disk tree asks for what is in a folder. */
export const diskAsk =
  (link: Reader) =>
  (dir: string, again: boolean, limit: number): Promise<DiskFolderAnswer> =>
    link.request('get-disk-folder-children', dir, again, limit);
