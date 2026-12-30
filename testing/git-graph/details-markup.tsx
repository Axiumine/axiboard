// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The details part of testing/git-graph/markup.tsx (D2b): renderToStaticMarkup
// of the components, under the names the legacy *Html builders had. The panel
// draws these components as live React roots (views/git-graph/root.tsx); the
// tests that read the HTML of one part keep their assertions through these.
//
// The icons beside React siblings are parsed from their SVG string by Icon,
// which needs a DOM: the node tests have none (a stand-in `document` at best),
// so a jsdom document is the global one while a component renders.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GgDetailsBody, GgFileList, GgFileRow, GgFolderRow, GgInlineDetails, GgLoading, GgOpenFilePane, GgSingleCommitHeader } from '../../src/renderer/views/git-graph/details';
import { GgDetailsDiffNone, GgFileWindow } from '../../src/renderer/views/git-graph/details-parts';

type Props<T> = T extends (props: infer P) => unknown ? P : never;

let dom: { window: { document: unknown } } | null = null;

function markup(node: ReactElement): string {
  const holder: { document?: unknown } = globalThis;
  const before = holder.document;
  if (!dom) {
    const { JSDOM } = require('jsdom') as { JSDOM: new (html: string) => { window: { document: unknown } } };
    dom = new JSDOM('<!doctype html><html><body></body></html>');
  }
  holder.document = dom.window.document;
  try {
    return renderToStaticMarkup(node);
  } finally {
    if (before === undefined) delete holder.document;
    else holder.document = before;
  }
}

export function gitGraphInlineDetailsHtml(state: Props<typeof GgInlineDetails>['state']): string {
  return markup(<GgInlineDetails state={state} />);
}

export function gitGraphDetailsBodyHtml(state: Props<typeof GgDetailsBody>['state']): string {
  return markup(<GgDetailsBody state={state} />);
}

export function gitGraphOpenFilePaneHtml(file: Props<typeof GgOpenFilePane>['file']): string {
  return markup(<GgOpenFilePane file={file} />);
}

export function gitGraphFileWindowHtml(file: Props<typeof GgFileWindow>['file'], spec: Props<typeof GgFileWindow>['spec']): string {
  return markup(<GgFileWindow file={file} spec={spec} />);
}

export function gitGraphSingleCommitHeaderHtml(commit: Props<typeof GgSingleCommitHeader>['commit'], kind?: string, state?: Props<typeof GgSingleCommitHeader>['state']): string {
  return markup(<GgSingleCommitHeader commit={commit} kind={kind} state={state} />);
}

export function gitGraphFileListHtml(files: Props<typeof GgFileList>['files'], opts: Props<typeof GgFileList>['opts']): string {
  return markup(<GgFileList files={files} opts={opts} />);
}

export function gitGraphFolderRowHtml(row: Props<typeof GgFolderRow>['row']): string {
  return markup(<GgFolderRow row={row} />);
}

export function gitGraphFileRowHtml(file: Props<typeof GgFileRow>['file'], opts: Props<typeof GgFileRow>['opts'] = {}): string {
  return markup(<GgFileRow file={file} opts={opts} />);
}

/** "Loading…" as the details panel and the file viewer's slot show it. */
export function gitGraphLoadingHtml(): string {
  return markup(<GgLoading />);
}

/** The error of a file that could not be loaded, in the viewer's slot. */
export function gitGraphFileErrorHtml(message: string | null): string {
  return markup(<GgDetailsDiffNone message={message} />);
}
