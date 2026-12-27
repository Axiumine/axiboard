// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/files/file-panel-install.ts (file-panel.js's names), for the tests that drive a page by
// them (testing/page-names/README.md): the functions the other scripts call by name, and filePanelState and
// currentPanelSessionId, which that script declared with `const` and `let` and the others read by name (window accessors).
import {
  applyBrowserFileAction,
  canManageBrowserEntry,
  currentPanel,
  fileTabsKey,
  getFilePanelState,
  handleClose,
  handleDiffSave,
  initFilePanel,
  openDiffTab,
  openFileInPanel,
  openFileTab,
  rekeyFilePanelState,
  setSessionMcpActive,
  switchPanel,
  toggleProjectBrowser,
} from '../../../../src/renderer/views/files/file-panel';
import { pageWindow } from '../../publish';

export function installFilePanel(target: Record<string, unknown> = pageWindow()): void {
  target.initFilePanel = initFilePanel;
  target.handleClose = handleClose;
  target.handleDiffSave = handleDiffSave;
  target.setSessionMcpActive = setSessionMcpActive;
  target.rekeyFilePanelState = rekeyFilePanelState;
  target.openDiffTab = openDiffTab;
  target.openFileTab = openFileTab;
  target.fileTabsKey = fileTabsKey;
  target.openFileInPanel = openFileInPanel;
  target.switchPanel = switchPanel;
  target.toggleProjectBrowser = toggleProjectBrowser;
  target.canManageBrowserEntry = canManageBrowserEntry;
  target.applyBrowserFileAction = applyBrowserFileAction;
  Object.defineProperty(target, 'filePanelState', { get: getFilePanelState, configurable: true, enumerable: true });
  Object.defineProperty(target, 'currentPanelSessionId', {
    get: () => currentPanel.sessionId,
    set: (value: string | null) => {
      currentPanel.sessionId = value;
    },
    configurable: true,
    enumerable: true,
  });
}
