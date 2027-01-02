// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// follow-link.ts — what a link of a Markdown file does, for the viewer and for the board: a section is scrolled to, a web
// address goes to the browser, a file opens in the app. A file with no preview is shown in the file manager, never
// launched: a Markdown file may be somebody else's text.
import { parseMarkdownLink } from '../../../../shared/src/markdown-links';
import type { ViewerApi } from './viewer-bridge';

export interface LinkTarget {
  filePath: string;
  line?: number;
  column?: number;
}

export interface LinkDeps {
  api: Pick<ViewerApi, 'openExternal' | 'openPath' | 'revealFile' | 'resolveDocumentLink'>;
  anchor: (anchor: string) => void;
  open: (target: LinkTarget, anchor: string) => unknown;
  missing: (path: string) => void;
  /** Whether what showed the link shows something else by now. */
  isStale?: () => boolean;
}

export async function followLink(href: string | null, from: string, deps: LinkDeps): Promise<void> {
  const link = parseMarkdownLink(href);
  if (link.kind === 'anchor') {
    deps.anchor(link.anchor);
    return;
  }
  // The main process opens web addresses only.
  if (link.kind === 'external') {
    await deps.api.openExternal(link.url);
    return;
  }
  if (link.kind !== 'file') return;
  const target = await deps.api.resolveDocumentLink(link.path, from);
  if (deps.isStale?.()) return;
  if (!target) deps.missing(link.path);
  else if (target.directory) await deps.api.openPath(target.filePath);
  else if (!target.viewable) await deps.api.revealFile(target.filePath);
  else await deps.open(target, link.anchor);
}
