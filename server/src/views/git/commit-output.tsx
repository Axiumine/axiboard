// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the hooks of a commit print: while it runs the last lines, which say what a commit that hangs waits for; of one
// that did not go through, all that git and they said, to be scrolled with the page keys.
import type { ScrollBoxRenderable } from '@opentui/core';
import { isRecord } from '@axiboard/shared/is-record';
import { textOf } from '@axiboard/shared/text-of';
import { useRef, useState, type ReactNode } from 'react';
import { useEngineEvent, useKeys } from '../../ui/hooks';
import { PlainWords } from '../../ui/long-text';
import { outputText } from '../../ui/plain-text';
import { Scroll } from '../../ui/scroll';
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
    setLines((was) => [...was, outputText(textOf(told['text']))].slice(-KEPT));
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

export function CommitFailure({ text, focused }: Readonly<{ text: string; focused: boolean }>): ReactNode {
  const theme = useTheme();
  const box = useRef<ScrollBoxRenderable>(null);
  const page = (by: number) => (): void => box.current?.scrollBy(by, 'viewport');
  useKeys(focused, [
    { key: 'pageup', label: 'scroll', run: page(-0.9) },
    { key: 'pagedown', label: 'scroll', run: page(0.9) },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={3}>
      <Scroll box={box} focused={false} wrap>
        <PlainWords text={text} color={theme.danger} />
      </Scroll>
    </box>
  );
}
