// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project flows (legacy/projects-view.js, promptNewTrack ... removeProjectFlow):
// the rename, attach, detach, delete-track, mark-done and stop-all flows with their
// dialogs, the snooze functions and the remove-project confirmation. Scenarios are
// written once against an abstract Driver: the legacy capture
// (project-flows.capture.test.ts) runs them on the extracted legacy code and writes the
// goldens; the TypeScript and React twin (src/renderer/views/project-flows/
// project-flows.golden.test.tsx) runs the same steps and must match them.
//
// The flows read many globals of the other legacy scripts. A World stands in for all of
// them (plain functions that record what they were asked, plain state), the same
// object on both sides: on the legacy side its members become window globals, on the
// twin side it is the environment the flows are built over.
// Made-up demo data only.
/// <reference lib="dom" />

import type { World, Json, GgOptions, GgHandle, Scenario } from './project-flows-world';
import { HOME, session, SHOP, CONFIRM, CANCEL, DIALOG } from './project-flows-world';
import { element } from '../read';
import { fieldOf } from '../../../src/common/unknown-values';
import { need } from '../../need-value';
import { setInnerHtml } from '../../test-dom';
import { RUNNING_SCENARIOS } from './project-flows-running.fixtures';
import { REMOVAL_SCENARIOS } from './project-flows-removal.fixtures';
export { GLOBAL_NAMES, NOW } from './project-flows-world';
export type { Driver, Started } from './project-flows-world';

export { plainValue } from './flow-value';

/** The state a scenario starts from: the same on both sides. */
export function createWorld(document: Document): World {
  const effects: unknown[] = [];
  const record = (entry: Json): void => {
    effects.push(entry);
  };
  const world: World = {
    effects,
    promptAnswers: [],
    running: new Set(),
    tasks: [],
    projectSessions: {},
    schedules: [],
    attention: false,
    treeProjects: [],
    gitStatusFails: false,
    lastFolder: `${HOME}/last`,
    branchName: null,
    projectsUi: { selectedProjectId: null, trackByProject: {}, navigationByProject: new Map() },
    placeholder: document.createElement('div'),
    sessionMap: new Map<string, Json>([
      ['s1', session({ sessionId: 's1', trackId: 't1', name: 'Fix login' })],
      ['s2', session({ sessionId: 's2', trackId: 't1', type: 'terminal' })],
      ['s3', session({ sessionId: 's3', trackId: 't2' })],
      ['s4', session({ sessionId: 's4', trackId: null, type: 'terminal' })],
    ]),
    activePtyIds: new Set(['s1', 's2', 's3']),
    sessionBusyState: new Map<string, boolean>(),
    PICONS: { clock: (size: number) => `<svg class="clock" width="${size}"></svg>` },
    loadProjects: () => {
      record({ loadProjects: true });
      return Promise.resolve();
    },
    showPromptDialog: (options) => {
      record({ prompt: options });
      return Promise.resolve(world.promptAnswers.length ? (world.promptAnswers.shift() ?? null) : null);
    },
    gitGraphOpenDialog: (options) => fakeGitGraphDialog(document, options),
    saveProjectsUi: () => record({ saveProjectsUi: true }),
    leaveProjectViews: () => record({ leaveProjectViews: true }),
    renderProjectList: () => record({ renderProjectList: true }),
    pollActiveSessions: () => record({ pollActiveSessions: true }),
    projectSessionsAll: (project) => world.projectSessions[project.id] || [],
    isSessionRunning: (id) => world.running.has(id),
    taskPseudoProject: () => ({ tasks: world.tasks }),
    sessionTitle: (s) => String(s.name || s.summary || s.sessionId),
    pathBasename: (p) => p.split('/').filter(Boolean).pop() || p,
    shortPathLabel: (p) => (p.startsWith(HOME) ? `~${p.slice(HOME.length)}` : p),
    lastAttachedFolder: () => world.lastFolder,
    projectBranchName: () => world.branchName,
    forgetTerminalHistory: (id) => record({ forgetTerminalHistory: id }),
    forgetPersistedTerminalSession: (id) => record({ forgetPersistedTerminalSession: id }),
    persistTerminalSession: (s) => record({ persistTerminalSession: { sessionId: s.sessionId, trackId: s.trackId, formerTrackName: s.formerTrackName } }),
    groupState: () => (world.attention ? 'attention' : 'idle'),
    currentProjectTree: () => ({ projects: world.treeProjects }),
    schedulesForProject: () => world.schedules,
  };
  return world;
}

/** A stand-in for git-graph-dialogs.js gitGraphOpenDialog (RF2's), with the same scaffold and keys. */
function fakeGitGraphDialog(document: Document, options: GgOptions): GgHandle {
  const { title, bodyHtml, primaryLabel = 'OK', primaryDanger = false, focusSelector, onSubmit, onCancel } = options;
  const overlay = document.createElement('div');
  overlay.className = 'add-project-overlay gg-dialog-overlay';
  const dialog = document.createElement('div');
  dialog.className = 'add-project-dialog gg-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const text = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  setInnerHtml(
    dialog,
    `
    <h3>${text(title)}</h3>
    <div class="gg-dialog-body">${bodyHtml}</div>
    <div class="gg-dialog-error" role="alert" hidden></div>
    <div class="add-project-actions">
      <button type="button" class="add-project-cancel-btn gg-dialog-cancel">Cancel</button>
      <button type="button" class="add-project-add-btn gg-dialog-primary${primaryDanger ? ' gg-dialog-primary-danger' : ''}">${text(primaryLabel)}</button>
    </div>`,
  );
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
  let closed = false;
  // Asked again after the await of a submit, which may have closed the dialog.
  const stillOpen = (): boolean => !closed;
  const error = element(dialog.querySelector('.gg-dialog-error'));
  const close = (): void => {
    if (closed) return;
    closed = true;
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const cancel = (): void => {
    close();
    if (onCancel) onCancel();
  };
  const submit = async (): Promise<void> => {
    if (closed || !onSubmit) return;
    error.textContent = '';
    error.hidden = true;
    try {
      await onSubmit();
    } catch (err) {
      if (stillOpen()) {
        error.textContent = String(fieldOf(err, 'message') || err);
        error.hidden = false;
      }
    }
  };
  function onKey(e: KeyboardEvent): void {
    if (closed) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      cancel();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      void submit();
    }
  }
  document.addEventListener('keydown', onKey, true);
  element(dialog.querySelector('.gg-dialog-cancel')).onclick = cancel;
  element(dialog.querySelector('.gg-dialog-primary')).onclick = () => {
    void submit();
  };
  const toFocus = dialog.querySelector<HTMLInputElement>(focusSelector || 'input,select,textarea');
  if (toFocus) {
    toFocus.focus();
    toFocus.select();
  }
  return { dialog, close };
}

export const SCENARIOS: Record<string, Scenario> = {
  // --- tracks, project, session ---
  'new-track-ok': {
    async run(d) {
      d.world.promptAnswers.push('Build');
      await d.call('promptNewTrack', SHOP);
      d.snap('done');
    },
  },
  'new-track-cancel': {
    async run(d) {
      await d.call('promptNewTrack', SHOP);
      d.snap('done');
    },
  },
  'new-track-error': {
    results: { createTrack: { error: 'A track with this name exists.' } },
    async run(d) {
      d.world.promptAnswers.push('Build');
      await d.call('promptNewTrack', SHOP);
      d.snap('done');
    },
  },
  'rename-project-ok': {
    async run(d) {
      d.world.promptAnswers.push('Shop v2');
      await d.call('renameProjectFlow', SHOP);
      d.snap('done');
    },
  },
  'rename-project-same-or-cancel': {
    async run(d) {
      d.world.promptAnswers.push(SHOP.name);
      await d.call('renameProjectFlow', SHOP);
      d.snap('same');
      await d.call('renameProjectFlow', SHOP);
      d.snap('cancelled');
    },
  },
  'rename-project-error': {
    results: { updateProject: { error: 'Could not save.' } },
    async run(d) {
      d.world.promptAnswers.push('New');
      await d.call('renameProjectFlow', SHOP);
      d.snap('done');
    },
  },
  'rename-track': {
    async run(d) {
      const track = { id: 't1', name: 'Build' };
      d.world.promptAnswers.push('Ship', 'Build', null);
      await d.call('renameTrackFlow', SHOP, track);
      d.snap('renamed');
      await d.call('renameTrackFlow', SHOP, track);
      d.snap('same');
      await d.call('renameTrackFlow', SHOP, track);
      d.snap('cancelled');
    },
  },
  'rename-track-error': {
    results: { updateTrack: { error: 'Nope' } },
    async run(d) {
      d.world.promptAnswers.push('Ship');
      await d.call('renameTrackFlow', SHOP, { id: 't1', name: 'Build' });
      d.snap('done');
    },
  },
  'rename-session': {
    async run(d) {
      const named = { sessionId: 's1', name: 'Fix login', aiTitle: 'Login page fix', summary: 'x' };
      d.world.promptAnswers.push('Better name', 'Login page fix', 'Fix login', null, 'From summary');
      await d.call('renameSessionFlow', named);
      d.snap('renamed', { session: named });
      await d.call('renameSessionFlow', named);
      d.snap('back-to-title', { session: named });
      const fresh = { sessionId: 's2', name: 'Fix login', aiTitle: 'Login page fix' };
      await d.call('renameSessionFlow', fresh);
      d.snap('same-as-current', { session: fresh });
      await d.call('renameSessionFlow', fresh);
      d.snap('cancelled', { session: fresh });
      const noTitle = { sessionId: 's3', summary: 'Summary line' };
      await d.call('renameSessionFlow', noTitle);
      d.snap('from-summary', { session: noTitle });
    },
  },
  // --- attach / detach ---
  'attach-folder': {
    results: { browseFolder: `${HOME}/picked` },
    async run(d) {
      await d.call('attachFolderFlow', SHOP, 'in-place');
      d.snap('browsed');
      await d.call('attachFolderFlow', SHOP, 'in-place', `${HOME}/given`);
      d.snap('given');
    },
  },
  'attach-folder-browse-cancelled': {
    results: { browseFolder: null },
    async run(d) {
      await d.call('attachFolderFlow', SHOP, 'worktree');
      d.snap('done');
    },
  },
  'attach-worktree-asks-branch': {
    async run(d) {
      d.world.promptAnswers.push('feat/new');
      await d.call('attachFolderFlow', SHOP, 'worktree', `${HOME}/wt/<one>`);
      d.snap('attached');
      await d.call('attachFolderFlow', SHOP, 'worktree', `${HOME}/wt/two`);
      d.snap('branch-cancelled');
    },
  },
  'attach-worktree-with-branch': {
    async run(d) {
      d.world.branchName = 'main';
      await d.call('attachFolderFlow', SHOP, 'worktree', `${HOME}/wt/three`);
      d.snap('done');
    },
  },
  'attach-folder-error': {
    results: { attachProjectFolder: { error: 'Not a git folder.' } },
    async run(d) {
      await d.call('attachFolderFlow', SHOP, 'in-place', `${HOME}/x`);
      d.snap('done');
    },
  },
  'detach-in-place': {
    async run(d) {
      const folder = need(SHOP.folders?.[0], 'a folder of the shop');
      const run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'detach-worktree-remove': {
    async run(d) {
      const folder = need(SHOP.folders?.[1], 'a folder of the shop');
      const run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      d.snap('open');
      await d.check('.detach-folder-remove', true);
      d.snap('checked');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'detach-worktree-no-branch-keep': {
    async run(d) {
      const folder = { path: `${HOME}/shop.worktrees/free`, mode: 'worktree' };
      const run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      d.snap('open');
      await d.check('.detach-folder-remove', true);
      await d.check('.detach-folder-remove', false);
      d.snap('unchecked');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'detach-cancel-and-escape': {
    async run(d) {
      const folder = need(SHOP.folders?.[1], 'a folder of the shop');
      let run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      await d.click(CANCEL);
      await run.done;
      d.snap('cancelled');
      run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      await d.keydown(DIALOG, 'Escape');
      await run.done;
      d.snap('escaped');
    },
  },
  'detach-dirty-force': {
    results: { detachProjectFolder: (_id: unknown, _path: unknown, opts?: { force?: boolean }) => (opts?.force ? { ok: true } : { dirty: true, error: 'It has uncommitted changes.' }) },
    async run(d) {
      const folder = need(SHOP.folders?.[1], 'a folder of the shop');
      const run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      await d.check('.detach-folder-remove', true);
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'detach-dirty-declined': {
    confirm: false,
    results: { detachProjectFolder: { dirty: true, error: 'It has uncommitted changes.' } },
    async run(d) {
      const folder = need(SHOP.folders?.[1], 'a folder of the shop');
      const run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'detach-error': {
    results: { detachProjectFolder: { error: 'Could not detach.' } },
    async run(d) {
      const run = await d.start('detachFolderFlow', SHOP, need(SHOP.folders?.[0], 'a folder of the shop'));
      await d.settle();
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  // --- delete track ---
  'delete-track-plain': {
    results: { deleteTrack: { sessionIds: ['s3'], formerTrackName: 'Build' } },
    async run(d) {
      d.world.projectsUi.trackByProject = { p1: 't1', p2: 't9' };
      const run = await d.start('deleteTrackFlow', SHOP, { id: 't1', name: 'Build <fast>' });
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done', { sessions: [...d.world.sessionMap.values()], ui: d.world.projectsUi.trackByProject });
    },
  },
  'delete-track-archive': {
    results: { deleteTrack: { sessionIds: [], formerTrackName: 'Build' } },
    async run(d) {
      d.world.projectsUi.trackByProject = { p1: 't9' };
      const run = await d.start('deleteTrackFlow', SHOP, { id: 't1', name: 'Build' });
      await d.settle();
      await d.check('.delete-track-archive', true);
      d.snap('checked');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done', { sessions: [...d.world.sessionMap.values()], ui: d.world.projectsUi.trackByProject });
    },
  },
  'delete-track-cancel-escape': {
    async run(d) {
      let run = await d.start('deleteTrackFlow', SHOP, { id: 't1', name: 'Build' });
      await d.settle();
      await d.click(CANCEL);
      await run.done;
      d.snap('cancelled');
      run = await d.start('deleteTrackFlow', SHOP, { id: 't1', name: 'Build' });
      await d.settle();
      await d.keydown(DIALOG, 'Escape');
      await run.done;
      d.snap('escaped', { sessions: [...d.world.sessionMap.values()] });
    },
  },
  'delete-track-error': {
    results: { deleteTrack: { error: 'Could not delete.' } },
    async run(d) {
      const run = await d.start('deleteTrackFlow', SHOP, { id: 't1', name: 'Build' });
      await d.settle();
      await d.click(CONFIRM);
      await run.done;
      d.snap('done', { sessions: [...d.world.sessionMap.values()] });
    },
  },
  ...RUNNING_SCENARIOS,
  ...REMOVAL_SCENARIOS,
};
