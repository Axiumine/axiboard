// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A unified diff, one file after another, with OpenTUI's diff.
import { pathToFiletype } from '@opentui/core';
import type { ReactNode } from 'react';
import { isCut, splitDiff, type FileDiffPart } from './diff-split';
import { withLf } from './line-endings';
import { Scroll } from './scroll';
import { Message } from './state';
import { useSyntaxStyle } from './syntax';
import { useTheme } from './theme';

export interface DiffViewProps {
  /** The text `git diff` gives, of one file or of many. */
  readonly diff: string;
  /** The file of a diff that does not name it, for its highlighting. */
  readonly path?: string | undefined;
  readonly view?: 'unified' | 'split' | undefined;
  readonly focused: boolean;
}

/** A file whose diff has no hunk (binary, a rename, a mode): its header lines say what happened. */
const hasHunks = (part: FileDiffPart): boolean => /^@@ /m.test(part.diff);

function FileDiff({ part, path, view }: Readonly<{ part: FileDiffPart; path: string; view: 'unified' | 'split' }>): ReactNode {
  const theme = useTheme();
  const style = useSyntaxStyle();
  const filetype = pathToFiletype(path);
  const highlight = filetype ? { filetype } : {};
  return (
    <box flexDirection="column" flexShrink={0}>
      {path ? (
        <text fg={theme.accent}>
          <b>{path}</b>
        </text>
      ) : null}
      {hasHunks(part) ? (
        <diff diff={part.diff} view={view} syntaxStyle={style} {...highlight} fg={theme.text} addedBg={theme.addedBg} removedBg={theme.removedBg} addedSignColor={theme.ok} removedSignColor={theme.danger} lineNumberFg={theme.muted} showLineNumbers wrapMode="none" />
      ) : (
        <text fg={theme.muted}>{part.diff.trimEnd()}</text>
      )}
    </box>
  );
}

export function DiffView({ diff, path, view = 'unified', focused }: DiffViewProps): ReactNode {
  // A file with CRLF lines: the carriage returns would draw as rows of their own, in the lines and in the paths.
  const parts = splitDiff(withLf(diff));
  if (!parts.length) return <Message text="No changes" />;
  return (
    <Scroll focused={focused}>
      {parts.map((part, at) => (
        <FileDiff key={`${at}:${part.path}`} part={part} path={part.path || (path ?? '')} view={view} />
      ))}
      {isCut(diff) ? <Message text="The diff is too long to show: its end is cut." tone="warning" /> : null}
    </Scroll>
  );
}
