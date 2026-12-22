// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/transcript/install.ts (message-search.js's and jsonl-viewer.js's names), for the tests that
// drive a page by them (testing/page-names/README.md): the top-level functions, and the lexical `jsonlSearch`, a getter
// on window (a bare name finds a property of window).
import { withReveal } from '../../../../src/renderer/views/sidebar/reveal';
import { getJsonlSearch, isJsonlViewCurrent, openJsonlViewer, showJsonlViewer } from '../../../../src/renderer/views/transcript/viewer';
import { renderJsonlText } from '../../../../src/renderer/views/transcript/text';
import { pageWindow } from '../../publish';

export function installTranscript(target: Record<string, unknown> = pageWindow()): void {
  target.renderJsonlText = renderJsonlText;
  target.openJsonlViewer = openJsonlViewer;
  target.isJsonlViewCurrent = isJsonlViewCurrent;
  target.showJsonlViewer = withReveal('showJsonlViewer', showJsonlViewer);
  Object.defineProperty(target, 'jsonlSearch', { get: getJsonlSearch, configurable: true });
}
