// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project a view of files works in.
import type { Project } from '@axiboard/shared/remote/dto';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';

export async function readProject(link: Link, projectId: string): Promise<Project> {
  const { projects } = await act(link, 'get-project-tree', false);
  const project = projects.find((one) => one.id === projectId);
  if (!project) throw new Error('This project is gone.');
  return project;
}
