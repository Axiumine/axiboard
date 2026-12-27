// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel's installation (file-panel-install.ts): the panel starts over, and the viewers get the hooks
// only index.html has, with the two that belong to the panel.
import { describe, expect, test, vi } from 'vitest';

const { resetFilePanel, forgetFilePanelState, onSessionForgotten, applyBrowserFileAction, canManageBrowserEntry, setViewerPageHooks, indexHooks } = vi.hoisted(() => ({
  resetFilePanel: vi.fn<() => void>(),
  forgetFilePanelState: vi.fn<(sessionId: string) => void>(),
  onSessionForgotten: vi.fn<(forget: (sessionId: string) => void) => void>(),
  applyBrowserFileAction: vi.fn(),
  canManageBrowserEntry: vi.fn(),
  setViewerPageHooks: vi.fn<(hooks: unknown) => void>(),
  indexHooks: vi.fn(() => ({ applyProjectFileAction: 'apply', projectTreeReveal: 'reveal', gitChangesConfirm: 'confirm' })),
}));
vi.mock('./file-panel', () => ({ resetFilePanel, forgetFilePanelState, applyBrowserFileAction, canManageBrowserEntry }));
vi.mock('../projects/helpers-island', () => ({ onSessionForgotten }));
vi.mock('../viewer/page-hooks', () => ({ setViewerPageHooks }));
vi.mock('./file-panel-page', () => ({ page: { indexHooks } }));

import { installFilePanel } from './file-panel-install';

describe('installFilePanel', () => {
  test("resets the panel first, then hands the viewers the page hooks and the panel's own", () => {
    const order: string[] = [];
    resetFilePanel.mockImplementation(() => {
      order.push('reset');
    });
    setViewerPageHooks.mockImplementation(() => {
      order.push('hooks');
    });
    installFilePanel();
    expect(order).toEqual(['reset', 'hooks']);
    expect(setViewerPageHooks).toHaveBeenCalledWith({
      applyProjectFileAction: 'apply',
      projectTreeReveal: 'reveal',
      gitChangesConfirm: 'confirm',
      applyBrowserFileAction,
      canManageBrowserEntry,
    });
  });

  test('has the panel forget the session whose terminal is destroyed', () => {
    installFilePanel();
    expect(onSessionForgotten).toHaveBeenCalledWith(forgetFilePanelState);
  });
});
