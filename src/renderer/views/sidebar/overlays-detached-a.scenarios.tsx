// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cases of overlays-detached-a.test.tsx (the bridge as it is, patches and
// all) and overlays-unpatched-a.test.tsx (a bridge without the patches, as
// after R21b part 2) for the files-and-git area: dialogs that a React portal or
// a classless container puts in the body, listeners that hear both windows,
// and one that stays on this window (added before the bridge).
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { act } from 'react';
import type { SidebarBridge } from './two-windows';
import { gitChangesConfirm } from '../git-workspace/workspace';
import { openStopWorkDialog } from '../project-flows/flows-dialogs';
import { installViewerToolbarKeys } from '../viewer/viewer-toolbar';
import { gitCommitToast } from '../git-changes/commit-dialog';
import { gitGraphDrawComparePopup, gitGraphUndrawComparePopup } from '../git-graph/compare/ComparePopup';
import { first } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

function pressIn(win: Window): void {
  win.dispatchEvent(new (unchecked<typeof globalThis>(win)).MouseEvent('pointerdown'));
}

function key(win: Window, name: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new (unchecked<typeof globalThis>(win)).KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  win.document.dispatchEvent(event);
  return event;
}

/** The window whose body holds `selector`: the sidebar's (`child`), this one, or none. */
function whichWindow(child: Window, selector: string): 'child' | 'main' | null {
  const holders = [['child', child.document], ['main', document]] as const;
  return holders.find(([, doc]) => doc.body.querySelector(selector))?.[0] ?? null;
}

export function overlayCasesA(makeBridge: (win: Window) => SidebarBridge): void {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

  const page = unchecked<Record<string, unknown>>(window);
  let bridge: SidebarBridge;
  let child: Window;
  const reveals: unknown[] = [];

  beforeAll(() => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    child = unchecked<Window>(frame.contentWindow);
    bridge = makeBridge(window);
    page.sidebarBridge = bridge;
    page.api = { revealMainFromSidebar: (...args: unknown[]) => { reveals.push(args); return Promise.resolve(); } };
  });

  afterEach(() => {
    bridge.detach();
    reveals.length = 0;
    vi.useRealTimers();
    for (const body of [document.body, child.document.body]) {
      for (const el of Array.from(body.querySelectorAll('.add-project-overlay, .git-commit-toast, #gg-cmp-overlay'))) el.remove();
    }
  });

  const whereIs = (selector: string): 'child' | 'main' | null => whichWindow(child, selector);

  describe('dialogs of the files and git views', () => {
    test('the Git changes confirm dialog stays in the main window, brings it forward once, and Escape in the sidebar window cancels it', async () => {
      bridge.attach(child);
      pressIn(child);
      let answer: Promise<boolean> | undefined;
      act(() => { answer = gitChangesConfirm({ title: 'Discard?', detail: 'Gone for good.', confirm: 'Discard' }); });
      expect(whereIs('.gg-confirm-overlay')).toBe('main');
      expect(document.body.querySelector('.gg-confirm-overlay')?.closest('[data-react-owned]')).not.toBeNull();
      // Brought forward once, as the portal mounts (once under StrictMode too).
      expect(reveals).toEqual([[true]]);
      act(() => { key(child, 'Escape'); });
      expect(await answer).toBe(false);
      expect(whereIs('.gg-confirm-overlay')).toBeNull();
    });

    test('the Compare popup of the History is a dialog: main window, brought forward once, marked as placed', () => {
      bridge.attach(child);
      pressIn(child);
      const { overlay } = gitGraphDrawComparePopup();
      expect(whereIs('#gg-cmp-overlay')).toBe('main');
      expect(overlay.hasAttribute('data-react-owned')).toBe(true);
      expect(reveals).toHaveLength(1);
      expect(() => gitGraphUndrawComparePopup(overlay)).not.toThrow();
      expect(whereIs('#gg-cmp-overlay')).toBeNull();
    });

    test('a project flow dialog (classless container) stays in the main window, brings nothing forward, and Escape in the sidebar window cancels it', async () => {
      bridge.attach(child);
      pressIn(child);
      let answer: Promise<boolean> | undefined;
      act(() => { answer = openStopWorkDialog({ title: 'Stop?', busyNote: 'Busy.', lines: ['one'] }); });
      expect(whereIs('.add-project-overlay')).toBe('main');
      expect(reveals).toHaveLength(0);
      act(() => { key(child, 'Escape'); });
      expect(await answer).toBe(false);
      expect(whereIs('.add-project-overlay')).toBeNull();
    });

    test('the commit toast (classless) stays in the main window and brings nothing forward', () => {
      bridge.attach(child);
      pressIn(child);
      act(() => gitCommitToast('Committed abc'));
      expect(whereIs('.git-commit-toast')).toBe('main');
      expect(reveals).toHaveLength(0);
      act(() => { (first(document.body, '.git-commit-toast')).click(); });
      expect(whereIs('.git-commit-toast')).toBeNull();
    });
  });

  describe('listeners', () => {
    test('a listener added before the bridge stays on this window: Ctrl+S is stopped in the main window only', () => {
      installViewerToolbarKeys();
      bridge.attach(child);
      expect(key(window, 's', { ctrlKey: true }).defaultPrevented).toBe(true);
      expect(key(child, 's', { ctrlKey: true }).defaultPrevented).toBe(false);
    });
  });

  describe('the sweep after each test: what one leaves open in either window must not reach the next', () => {
    test('a dialog left open in both windows', () => {
      for (const doc of [document, child.document]) doc.body.append(Object.assign(doc.createElement('div'), { className: 'add-project-overlay' }));
      expect(whereIs('.add-project-overlay')).toBe('child');
    });

    test('is gone in the next test', () => {
      expect(whereIs('.add-project-overlay')).toBeNull();
    });
  });
}
