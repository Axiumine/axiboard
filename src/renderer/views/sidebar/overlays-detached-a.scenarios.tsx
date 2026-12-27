// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cases of overlays-detached-a.test.tsx (the bridge as it is, patches and
// all) and overlays-unpatched-a.test.tsx (a bridge without the patches, as
// after R21b part 2) for the files-and-git area: dialogs that a React portal or
// a classless container puts in the body, listeners that hear both windows,
// and one that stays on this window (added before the bridge).
import { describe, expect, test } from 'vitest';
import { act } from 'react';
import type { SidebarBridge } from './two-windows';
import { gitChangesConfirm } from '../git-workspace/workspace';
import { openStopWorkDialog } from '../project-flows/flows-dialogs';
import { installViewerToolbarKeys } from '../viewer/viewer-toolbar';
import { gitCommitToast } from '../git-changes/commit-dialog';
import { gitGraphDrawComparePopup, gitGraphUndrawComparePopup } from '../git-graph/compare/ComparePopup';
import { first } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { pressIn, sidebarStage } from './overlays-stage.scenarios';
import type { SidebarStage } from './overlays-stage.scenarios';

function key(win: Window, name: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new (unchecked<typeof globalThis>(win).KeyboardEvent)('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  win.document.dispatchEvent(event);
  return event;
}

function gitDialogCases(stage: SidebarStage): void {
  const { reveals, whereIs } = stage;

  test('the Git changes confirm dialog stays in the main window, brings it forward once, and Escape in the sidebar window cancels it', async () => {
    stage.bridge.attach(stage.child);
    pressIn(stage.child);
    let answer: Promise<boolean> | undefined;
    act(() => {
      answer = gitChangesConfirm({ title: 'Discard?', detail: 'Gone for good.', confirm: 'Discard' });
    });
    expect(whereIs('.gg-confirm-overlay')).toBe('main');
    expect(document.body.querySelector('.gg-confirm-overlay')?.closest('[data-react-owned]')).not.toBeNull();
    // Brought forward once, as the portal mounts (once under StrictMode too).
    expect(reveals).toEqual([[true]]);
    act(() => {
      key(stage.child, 'Escape');
    });
    expect(await answer).toBe(false);
    expect(whereIs('.gg-confirm-overlay')).toBeNull();
  });

  test('the Compare popup of the History is a dialog: main window, brought forward once, marked as placed', () => {
    stage.bridge.attach(stage.child);
    pressIn(stage.child);
    const { overlay } = gitGraphDrawComparePopup();
    expect(whereIs('#gg-cmp-overlay')).toBe('main');
    expect(overlay.hasAttribute('data-react-owned')).toBe(true);
    expect(reveals).toHaveLength(1);
    expect(() => gitGraphUndrawComparePopup(overlay)).not.toThrow();
    expect(whereIs('#gg-cmp-overlay')).toBeNull();
  });
}

function flowDialogCases(stage: SidebarStage): void {
  const { reveals, whereIs } = stage;

  test('a project flow dialog (classless container) stays in the main window, brings nothing forward, and Escape in the sidebar window cancels it', async () => {
    stage.bridge.attach(stage.child);
    pressIn(stage.child);
    let answer: Promise<boolean> | undefined;
    act(() => {
      answer = openStopWorkDialog({ title: 'Stop?', busyNote: 'Busy.', lines: ['one'] });
    });
    expect(whereIs('.add-project-overlay')).toBe('main');
    expect(reveals).toHaveLength(0);
    act(() => {
      key(stage.child, 'Escape');
    });
    expect(await answer).toBe(false);
    expect(whereIs('.add-project-overlay')).toBeNull();
  });

  test('the commit toast (classless) stays in the main window and brings nothing forward', () => {
    stage.bridge.attach(stage.child);
    pressIn(stage.child);
    act(() => gitCommitToast('Committed abc'));
    expect(whereIs('.git-commit-toast')).toBe('main');
    expect(reveals).toHaveLength(0);
    act(() => {
      first(document.body, '.git-commit-toast').click();
    });
    expect(whereIs('.git-commit-toast')).toBeNull();
  });
}

function listenerCases(stage: SidebarStage): void {
  test('a listener added before the bridge stays on this window: Ctrl+S is stopped in the main window only', () => {
    installViewerToolbarKeys();
    stage.bridge.attach(stage.child);
    expect(key(window, 's', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(key(stage.child, 's', { ctrlKey: true }).defaultPrevented).toBe(false);
  });
}

function sweepCases(stage: SidebarStage): void {
  const { whereIs } = stage;

  test('a dialog left open in both windows', () => {
    for (const doc of [document, stage.child.document]) doc.body.append(Object.assign(doc.createElement('div'), { className: 'add-project-overlay' }));
    expect(whereIs('.add-project-overlay')).toBe('child');
  });

  test('is gone in the next test', () => {
    expect(whereIs('.add-project-overlay')).toBeNull();
  });
}

export function overlayCasesA(makeBridge: (win: Window) => SidebarBridge): void {
  const stage = sidebarStage(makeBridge, { sweep: '.add-project-overlay, .git-commit-toast, #gg-cmp-overlay' });

  describe('dialogs of the files and git views', () => {
    gitDialogCases(stage);
    flowDialogCases(stage);
  });

  describe('listeners', () => {
    listenerCases(stage);
  });

  describe('the sweep after each test: what one leaves open in either window must not reach the next', () => {
    sweepCases(stage);
  });
}
