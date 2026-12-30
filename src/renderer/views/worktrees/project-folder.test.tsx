// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project folder's row in the Worktrees view (a repository of its own,
// listed first as "project"): shown in the Git tab like an attached folder,
// never attached, detached, moved or removed from here, and badged.
// Run: npx vitest run src/renderer/views/worktrees/project-folder.test.tsx
import { expect, test } from 'vitest';
import { wtFolderFor, wtRowMenuItems } from './worktrees-menus';
import { wtBadges } from './worktrees-list';
import type { Worktree, WorktreeRepo } from './worktrees-list';
import { wireProjects } from '../../app/wire/projects';

wireProjects();

const ROOT = '/home/u/Axiboard/shop';
const project = { id: 'p1', root: ROOT, folders: [{ path: '/work/app' }] };
const repo: WorktreeRepo = { id: `${ROOT}/.git`, name: 'project', mainPath: ROOT, project: true, attachedFolders: [ROOT] };

const labels = (items: { label?: string }[]) => items.map((item) => item.label).filter(Boolean);

test("the project folder's main worktree: shown in the Git tab, nothing to attach, move or remove", () => {
  const wt: Worktree = { path: ROOT, isMain: true, exists: true, attached: false, projectFolder: true, branch: 'main' };
  expect(wtFolderFor(project, wt)).toEqual({ path: ROOT });
  const items = wtRowMenuItems(project, repo, wt);
  const names = labels(items as { label?: string }[]);
  expect(names).toContain('Show in the Git tab');
  const show = (items as { label?: string; disabled?: boolean }[]).find((item) => item.label === 'Show in the Git tab');
  expect(show?.disabled).toBe(false);
  for (const gone of ['Attach to project', 'Detach from project', 'Move…', 'Remove…', 'Lock…']) expect(names).not.toContain(gone);
  expect(wtBadges(wt).map((badge) => badge.text)).toContain('Project folder');
});

test('the project folder as a linked worktree is not moved or removed either', () => {
  const wt: Worktree = { path: ROOT, isMain: false, exists: true, attached: false, projectFolder: true, branch: 'proj' };
  const names = labels(wtRowMenuItems(project, { ...repo, name: 'app', project: false }, wt) as { label?: string }[]);
  for (const gone of ['Attach to project', 'Move…', 'Remove…', 'Repair']) expect(names).not.toContain(gone);
});

test('another worktree keeps its menu', () => {
  const wt: Worktree = { path: '/work/app.worktrees/fix', isMain: false, exists: true, attached: false, branch: 'fix' };
  expect(wtFolderFor(project, wt)).toBeNull();
  const names = labels(wtRowMenuItems(project, repo, wt) as { label?: string }[]);
  expect(names).toContain('Attach to project');
  expect(names).toContain('Remove…');
  expect(wtBadges(wt).map((badge) => badge.text)).not.toContain('Project folder');
});
