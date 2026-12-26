// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/viewer/install.ts (viewer-toolbar.js, json-reader.js, viewer-panel.js, editor-tabs.js and
// file-actions.js's names), for the tests that drive a page by them (testing/page-names/README.md).
import { ViewerPanel, flushViewerDrafts } from '../../../../src/renderer/views/viewer/viewer-panel';
import { JsonReader } from '../../../../src/renderer/views/viewer/json-reader';
import { createViewerToolbar, flashButtonText, toggleMarkdownPreview } from '../../../../src/renderer/views/viewer/viewer-toolbar';
import {
  EditorTabs,
  announceEditorTabs,
  closeFileInEditors,
  editorFileName,
  editorPinnedFirst,
  editorProjectName,
  editorProjectRoot,
  editorRelativePath,
  editorTabLabels,
  editorTabSyntax,
  editorTabsAfterPin,
  editorTabsToClose,
  storedEditorTabs,
} from '../../../../src/renderer/views/viewer/editor-tabs';
import {
  bindFileEntryMenu,
  fileEntryMenuItems,
  openUnsupportedFile,
  projectEntryPath,
  remapFileActionPath,
  remapFileActionRelative,
} from '../../../../src/renderer/views/viewer/file-actions';
import { pageWindow } from '../../publish';

/** The viewers' globals, as the classic scripts declared them. */
export function installViewer(target: Record<string, unknown> = pageWindow()): void {
  // viewer-toolbar.js
  target.flashButtonText = flashButtonText;
  target.toggleMarkdownPreview = toggleMarkdownPreview;
  target.createViewerToolbar = createViewerToolbar;
  // json-reader.js
  target.JsonReader = JsonReader;
  // viewer-panel.js
  target.ViewerPanel = ViewerPanel;
  target.flushViewerDrafts = flushViewerDrafts;
  // editor-tabs.js
  target.EditorTabs = EditorTabs;
  target.editorTabLabels = editorTabLabels;
  target.editorRelativePath = editorRelativePath;
  target.editorProjectRoot = editorProjectRoot;
  target.editorProjectName = editorProjectName;
  target.editorTabsToClose = editorTabsToClose;
  target.editorPinnedFirst = editorPinnedFirst;
  target.editorTabsAfterPin = editorTabsAfterPin;
  target.editorFileName = editorFileName;
  target.storedEditorTabs = storedEditorTabs;
  target.announceEditorTabs = announceEditorTabs;
  target.closeFileInEditors = closeFileInEditors;
  target.editorTabSyntax = editorTabSyntax;
  // file-actions.js
  target.projectEntryPath = projectEntryPath;
  target.remapFileActionPath = remapFileActionPath;
  target.remapFileActionRelative = remapFileActionRelative;
  target.openUnsupportedFile = openUnsupportedFile;
  target.fileEntryMenuItems = fileEntryMenuItems;
  target.bindFileEntryMenu = bindFileEntryMenu;
}
