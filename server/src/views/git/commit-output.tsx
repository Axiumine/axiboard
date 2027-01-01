// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the hooks of a commit print while it runs: the last lines, which say what a commit that hangs waits for.
import { isRecord } from '@axiboard/shared/is-record';
import { textOf } from '@axiboard/shared/text-of';
import { useState, type ReactNode } from 'react';
import { useEngineEvent } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';

/** As many as fit under the message. */
const KEPT = 8;

interface CommitOutput {
  readonly lines: readonly string[];
  readonly clear: () => void;
}

export function useCommitOutput(folder: string): CommitOutput {
  const [lines, setLines] = useState<readonly string[]>([]);
  useEngineEvent(({ event, args }) => {
    if (event !== 'git-graph-action-progress') return;
    const [told] = args;
    if (!isRecord(told) || told['folderPath'] !== folder || told['actionId'] !== 'commitStaged') return;
    setLines((was) => [...was, plainText(textOf(told['text']))].slice(-KEPT));
  });
  return { lines, clear: () => setLines([]) };
}

export function CommitLines({ lines }: Readonly<{ lines: readonly string[] }>): ReactNode {
  const theme = useTheme();
  if (!lines.length) return null;
  return (
    <box flexDirection="column" flexShrink={1} overflow="hidden">
      {lines.map((line, at) => (
        <text key={at} fg={theme.muted} wrapMode="none" truncate flexShrink={0}>
          {line}
        </text>
      ))}
    </box>
  );
}
