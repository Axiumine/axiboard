// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The vendor libraries the pages loaded with tags of their own until R24
// (index.html: codemirror-bundle.js, jsonc-parser-bundle.js, DOMPurify and
// xterm from node_modules; file-window.html: the editor, DOMPurify, the JSONC
// parser). Vite bundles them into the page's islands entry now, and the modules
// that use them import xterm and the JSONC parser as packages. The three the
// views look up when they run are installed in the registry
// (app/page-vendors.ts) instead of window.createCodeEditor and its siblings,
// window.marked and window.DOMPurify: the editor (codemirror-bundle.js), the
// Markdown parser it configures, and DOMPurify.
//
// The tests that run a page's tags in jsdom (testing/golden/load-legacy.js) build
// the entry with this module stubbed (testing/islands-build.js): there the page
// has no editor, and a test that wants one puts stubs on its window, which the
// registry reads (testing/page-vendors-window.js).
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { createEditorApi } from '../editor/codemirror-setup';
import { setPageVendors } from './page-vendors';
import type { PageDomPurify, ProjectOpener } from './page-vendors';

/**
 * Gives this page the editor, marked and DOMPurify. Once per page. The main window's entry also gives its
 * project switch (selectProject, as the openers wrap it), for the editor's status bar menu; a file window has none.
 */
export function installPageVendors({ selectProject }: { selectProject?: ProjectOpener } = {}): void {
  setPageVendors({
    editor: createEditorApi(),
    marked,
    domPurify: DOMPurify as unknown as PageDomPurify,
    ...(selectProject ? { selectProject } : {}),
  });
}
