// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pick of a project, for what runs in one.
import type { Project } from '@axiboard/shared/remote/dto';
import type { Dialogs } from '../../ui/contract';

/** The project picked among those that are open, at once when there is one; null with none, which is said. */
export async function pickProject(dialogs: Dialogs, projects: readonly Project[], asked: { title: string; none: string }): Promise<Project | null> {
  const open = projects.filter((project) => project.status !== 'done').toSorted((a, b) => a.name.localeCompare(b.name));
  if (!open.length) dialogs.notice(asked.none, 'error');
  if (open.length < 2) return open[0] ?? null;
  const picked = await dialogs.pick({ title: asked.title, choices: open.map(({ id, name }) => ({ id, title: name })) });
  return open.find((project) => project.id === picked) ?? null;
}
