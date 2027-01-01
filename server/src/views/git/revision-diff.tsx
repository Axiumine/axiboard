// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff of one file between two revisions: the computer sends the two versions.
import { lineDiff } from '@axiboard/shared/git-line-diff';
import type { ReactNode } from 'react';
import { DiffView, type DiffViewProps } from '../../ui/diff-view';
import { useLoaded } from '../../ui/hooks';
import { State } from '../../ui/state';

export interface Revisions {
  readonly id: string;
  readonly folder: string;
  readonly from: string;
  /** null is the working tree. */
  readonly to: string | null;
  readonly path: string;
}

/** The two versions as the text `git diff` gives. */
export function unified(path: string, before: string, after: string): string {
  const lines = lineDiff(before, after);
  if (lines.some((line) => line.kind === 'meta')) return `--- a/${path}\n+++ b/${path}\n${lines.map((line) => line.text).join('\n')}\n`;
  return lines.length ? `--- a/${path}\n+++ b/${path}\n${lines.map((line) => line.text).join('\n')}\n` : '';
}

export function RevisionDiff({ asked, focused, onFile }: Readonly<{ asked: Revisions; focused: boolean; onFile?: DiffViewProps['onFile'] }>): ReactNode {
  const { id, folder, from, to, path } = asked;
  const loaded = useLoaded(`git-revisions:${id}\n${folder}\n${from}\n${to}\n${path}`, async (link) => {
    const answer = await link.request('get-git-graph-file-diff-between', id, folder, from, to, path);
    if (answer.error) throw new Error(answer.error);
    return unified(path, answer.oldContent ?? '', answer.newContent ?? '');
  });
  return <State of={loaded}>{(diff) => <DiffView diff={diff} path={path} focused={focused} onFile={onFile} />}</State>;
}
