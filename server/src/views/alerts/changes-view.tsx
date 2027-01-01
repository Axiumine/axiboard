// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change a session started with IDE emulation wants to make to a file: accept it, as it is or with its text edited, or
// reject it. The first answer wins, here, on a phone or in a window.
import { lineDiff } from '@axiboard/shared/git-line-diff';
import { diffsFrom, type PendingDiff } from '@axiboard/shared/ide-diffs';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { DiffView, List, Message, State, type DiffViewProps, type ListRow } from '../../ui/kit';
import { attempt } from '../attempt';

/** The two versions of the file as the diff the viewer draws; empty when they are the same or too far apart. */
export function unifiedDiff({ oldFilePath, oldContent, newContent }: PendingDiff): string {
  const lines = lineDiff(oldContent, newContent).filter((line) => line.kind !== 'meta');
  if (!lines.length) return '';
  return [`--- a/${oldFilePath}`, `+++ b/${oldFilePath}`, ...lines.map((line) => line.text)].join('\n') + '\n';
}

const diffRow = (diff: PendingDiff): ListRow => ({ title: diff.oldFilePath, detail: diff.tabName, mark: '±', tone: 'warning' });

function useAnswer(reload: () => void) {
  const { link, dialogs } = useShell();
  const done = async (ask: () => Promise<{ ok: boolean }>): Promise<void> => {
    await attempt(dialogs, async () => {
      if (!(await ask()).ok) dialogs.notice('Someone answered this change first.');
    });
    reload();
  };
  return {
    accept: (diff: PendingDiff) => done(() => link.request('mcp-diff-response', diff.sessionId, diff.diffId, 'accept')),
    reject: (diff: PendingDiff) => done(() => link.request('mcp-diff-response', diff.sessionId, diff.diffId, 'reject')),
    edit: async (diff: PendingDiff): Promise<void> => {
      const text = await dialogs.prompt({ title: 'Edit the proposed file', initial: diff.newContent, multiline: true });
      if (text === null) return;
      await done(() => (text === diff.newContent ? link.request('mcp-diff-response', diff.sessionId, diff.diffId, 'accept') : link.request('mcp-diff-accept-edited', diff.sessionId, diff.diffId, text)));
    },
  };
}

type Pane = 'list' | 'diff';

function Change({ diff, focused, onFile }: Readonly<{ diff: PendingDiff; focused: boolean; onFile: DiffViewProps['onFile'] }>): ReactNode {
  const unified = unifiedDiff(diff);
  if (unified) return <DiffView diff={unified} path={diff.oldFilePath} focused={focused} onFile={onFile} />;
  return <Message text={diff.oldContent === diff.newContent ? 'No differences.' : 'Too many changes to show here.'} />;
}

/**
 * The keys that answer, in a part of their own before the diff: the status line then names them first, and on a narrow
 * screen cuts the diff's keys and not these.
 */
function AnswerKeys({ focused, bindings }: Readonly<{ focused: boolean; bindings: readonly KeyBinding[] }>): null {
  useKeys(focused, bindings);
  return null;
}

/** The waiting changes, the one asked for or the first one selected. */
function usePending(target: ViewProps['target']) {
  const loaded = useLoaded('diffs', async (link) => Object.values(diffsFrom(await link.request('list-pending-diffs'))), ['mcp-open-diff', 'mcp-diff-resolved', 'mcp-close-tab', 'mcp-close-all-diffs', 'process-exited', 'session-detected', 'session-forked']);
  const [selected, setSelected] = useState<string | null>(target.focusOn?.['diffId'] ?? null);
  const diffs = (loaded.data ?? []).filter((diff) => !target.sessionId || diff.sessionId === target.sessionId);
  return { loaded, diffs, diff: diffs.find(({ diffId }) => diffId === selected) ?? diffs[0], select: setSelected };
}

export function ChangesView({ target, focused }: ViewProps): ReactNode {
  const { loaded, diffs, diff, select } = usePending(target);
  const answer = useAnswer(loaded.reload);
  const [pane, setPane] = useState<Pane>('diff');
  const keys: KeyBinding[] = [];
  if (diff) {
    keys.push({ key: 'a', label: 'accept', run: () => void answer.accept(diff) });
    keys.push({ key: 'r', label: 'reject', run: () => void answer.reject(diff) });
    keys.push({ key: 'e', label: 'edit', run: () => void answer.edit(diff) });
    if (diffs.length > 1) keys.push({ key: 'tab', label: 'files or diff', run: () => setPane(pane === 'diff' ? 'list' : 'diff') });
  }
  // `f` in the diff goes to the next change that waits.
  const step = (direction: 1 | -1): void => {
    const at = diffs.findIndex((one) => one === diff);
    const next = diffs.at((at + direction) % diffs.length);
    if (next) select(next.diffId);
  };
  return (
    <State of={loaded}>
      {() =>
        diff ? (
          <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
            <AnswerKeys focused={focused} bindings={keys} />
            <box flexDirection="column" height={Math.min(diffs.length, 5)} flexShrink={0}>
              <List items={diffs} keyOf={(one) => one.diffId} row={diffRow} focused={focused && pane === 'list'} selected={diff.diffId} onSelect={(one) => select(one.diffId)} />
            </box>
            <Change key={diff.diffId} diff={diff} focused={focused && (pane === 'diff' || diffs.length < 2)} onFile={diffs.length > 1 ? step : undefined} />
          </box>
        ) : (
          <Message text="No change waits for your answer." />
        )
      }
    </State>
  );
}
