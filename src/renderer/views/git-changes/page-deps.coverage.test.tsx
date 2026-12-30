// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Changes tab's page-deps.ts: each entry hands what it is given to the module it stands for, and answers what that returns.
// Run: npx vitest run src/renderer/views/git-changes/page-deps.coverage.test.tsx
import { expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fileIconHtml: vi.fn(() => '<i>icon</i>'),
  showContextMenu: vi.fn(() => 'menu'),
  gitGraphOpenDialog: vi.fn(() => 'dialog'),
  gitGraphRefreshAfterCommit: vi.fn(),
  gitChangesConfirm: vi.fn(() => Promise.resolve(true)),
  projectGitView: vi.fn(() => 'history'),
  knImpactButtonHtml: vi.fn(() => '<b>impact</b>'),
  knIsAttached: vi.fn(() => true),
  knOpenImpact: vi.fn(),
  selectedProject: vi.fn(() => ({ id: 'p' })),
  projectTab: vi.fn(() => 'git'),
  shareViewerDraft: vi.fn(),
  gitChangesRefreshAfterCommit: vi.fn(),
  gitCommitToast: vi.fn(),
  openCommitDialog: vi.fn(() => 'opened'),
}));

vi.mock('../../ui/file-icons', () => ({ fileIconHtml: mocks.fileIconHtml }));
vi.mock('../../ui/context-menu', () => ({ showContextMenu: mocks.showContextMenu }));
vi.mock('../git-graph/dialogs/dialogs', () => ({ gitGraphOpenDialog: mocks.gitGraphOpenDialog }));
vi.mock('../git-graph/data', () => ({ gitGraphRefreshAfterCommit: mocks.gitGraphRefreshAfterCommit }));
vi.mock('../git-workspace/workspace', () => ({ gitChangesConfirm: mocks.gitChangesConfirm, projectGitView: mocks.projectGitView }));
vi.mock('../knowledge/links', () => ({
  knImpactButtonHtml: mocks.knImpactButtonHtml,
  knIsAttached: mocks.knIsAttached,
  knOpenImpact: mocks.knOpenImpact,
}));
vi.mock('../projects/helpers-island', () => ({
  projectHelpers: () => ({ selectedProject: mocks.selectedProject, projectTab: mocks.projectTab }),
}));
vi.mock('../viewer/viewer-panel', () => ({ shareViewerDraft: mocks.shareViewerDraft }));
vi.mock('./changes-store', () => ({ gitChangesRefreshAfterCommit: mocks.gitChangesRefreshAfterCommit }));
vi.mock('./commit-dialog', () => ({ gitCommitToast: mocks.gitCommitToast, openCommitDialog: mocks.openCommitDialog }));

import { pageDeps } from './page-deps';
import { wireGitChanges } from '../../app/wire/git-changes';
import { unchecked } from '../../../../testing/stand-in';

const project = unchecked<never>({ id: 'p' });

test('before the wiring, an entry of a module above the Changes says it is not wired', () => {
  expect(() => pageDeps.gitGraphRefreshAfterCommit('p1')).toThrow(ReferenceError);
  wireGitChanges();
});

test('the project page entries answer what the project helpers and the workspace answer', () => {
  expect(pageDeps.selectedProject()).toEqual({ id: 'p' });
  expect(pageDeps.projectTab(project)).toBe('git');
  expect(mocks.projectTab).toHaveBeenCalledWith(project);
  expect(pageDeps.projectGitView(project)).toBe('history');
  expect(mocks.projectGitView).toHaveBeenCalledWith(project);
});

test('the icon, menu and impact entries pass their arguments on', () => {
  expect(pageDeps.fileIconHtml('a.ts', { dir: false, open: false })).toBe('<i>icon</i>');
  expect(mocks.fileIconHtml).toHaveBeenCalledWith('a.ts', { dir: false, open: false });
  const items = unchecked<never>([{ label: 'x' }]);
  expect(pageDeps.showContextMenu(items, { x: 1, y: 2 })).toBe('menu');
  expect(mocks.showContextMenu).toHaveBeenCalledWith(items, { x: 1, y: 2 });
  expect(pageDeps.knImpactButtonHtml()).toBe('<b>impact</b>');
  expect(pageDeps.knIsAttached({ id: 'k' }, '/f')).toBe(true);
  expect(mocks.knIsAttached).toHaveBeenCalledWith({ id: 'k' }, '/f');
  pageDeps.knOpenImpact({ id: 'k' }, '/f', 'main', 'abc');
  expect(mocks.knOpenImpact).toHaveBeenCalledWith({ id: 'k' }, '/f', 'main', 'abc');
});

test('the confirm, draft and dialog entries hand over to the workspace, the viewer and the commit dialog', async () => {
  const question = unchecked<never>({ title: 'Sure?' });
  expect(await pageDeps.gitChangesConfirm(question)).toBe(true);
  expect(mocks.gitChangesConfirm).toHaveBeenCalledWith(question);
  const draft = unchecked<never>({ path: 'a.ts' });
  pageDeps.shareViewerDraft(draft);
  expect(mocks.shareViewerDraft).toHaveBeenCalledWith(draft);
  expect(pageDeps.openCommitDialog({ projectId: 'p' })).toBe('opened');
  expect(mocks.openCommitDialog).toHaveBeenCalledWith({ projectId: 'p' });
  const options = unchecked<never>({ kind: 'branch' });
  expect(pageDeps.gitGraphOpenDialog(options)).toBe('dialog');
  expect(mocks.gitGraphOpenDialog).toHaveBeenCalledWith(options);
});

test('the refresh and toast entries reach the graph, the changes store and the toast', () => {
  pageDeps.gitGraphRefreshAfterCommit('p1');
  expect(mocks.gitGraphRefreshAfterCommit).toHaveBeenCalledWith('p1');
  pageDeps.gitChangesRefreshAfterCommit('p2');
  expect(mocks.gitChangesRefreshAfterCommit).toHaveBeenCalledWith('p2');
  pageDeps.gitCommitToastStandIn('done');
  expect(mocks.gitCommitToast).toHaveBeenCalledWith('done');
});
