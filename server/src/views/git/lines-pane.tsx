// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Staging (or unstaging) hunks and lines of a file's diff: pick them, then enter.
import { parseUnifiedDiff, type ParsedDiff } from '@axiboard/shared/git-diff-model';
import { diffRows, linesLabel, NO_PICKS, pickedLines, stageOutcome, stageVerb, toggleHunk, toggleLine, wholeFileOnlyReason, type DiffRow, type Picked } from '@axiboard/shared/git-staging';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useKeys, useShell } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/list';
import { Message, State } from '../../ui/state';
import { useSideDiff, type FileAsked } from './diff-pane';
import { attempt } from './failure';

export interface LinesPaneProps {
  /** Its side is 'staged' or 'unstaged': what is picked is unstaged or staged. */
  readonly file: FileAsked & { readonly side: 'staged' | 'unstaged' };
  readonly focused: boolean;
  /** Something was staged, or the user left. */
  readonly onDone: (changed: boolean) => void;
}

type LineRow = Extract<DiffRow, { kind: 'line' }>;

/** A line that can be picked: not one of the context around it. */
const changeOf = (row: DiffRow | undefined): LineRow | null => (row?.kind === 'line' && (row.lineKind === 'add' || row.lineKind === 'remove') ? row : null);

function rowOf(row: DiffRow, picked: Picked): ListRow {
  if (row.kind === 'hunk') return { title: row.text, tone: 'info' };
  if (row.kind === 'meta') return { title: row.text, tone: 'muted' };
  const change = changeOf(row);
  if (!change) return { title: row.text, indent: 4 };
  return { title: row.text, mark: picked.has(change.index) ? '[x]' : '[ ]', tone: change.lineKind === 'add' ? 'ok' : 'danger' };
}

interface Picking {
  readonly parsed: ParsedDiff;
  readonly rows: readonly DiffRow[];
  readonly diffId: string;
  readonly reason: string | null;
}

function pickingOf(data: { diff?: string | undefined; diffId?: string | undefined; truncated?: boolean | undefined }): Picking {
  const parsed = parseUnifiedDiff(data.diff ?? '');
  return { parsed, rows: diffRows(parsed), diffId: data.diffId ?? '', reason: wholeFileOnlyReason(parsed, data.truncated === true) };
}

/** What is picked belongs to the diff it was picked in: after a reload the same numbers are other lines. */
function useInDiff(diffId: string): readonly [Picked, (change: (was: Picked) => Picked) => void] {
  const [held, setHeld] = useState<{ readonly diffId: string; readonly lines: Picked }>({ diffId: '', lines: NO_PICKS });
  const linesIn = (was: typeof held): Picked => (was.diffId === diffId ? was.lines : NO_PICKS);
  return [linesIn(held), (change) => setHeld((was) => ({ diffId, lines: change(linesIn(was)) }))];
}

/** Picks the lines and stages them. */
function usePicks({ file, onDone }: LinesPaneProps, picking: Picking | null, row: () => DiffRow | undefined) {
  const { link, dialogs } = useShell();
  const [picked, setPicked] = useInDiff(picking?.diffId ?? '');
  const flip = (hunk: boolean): void => {
    const at = row();
    if (!picking || at === undefined || at.kind === 'meta') return;
    const change = changeOf(at);
    if (hunk) setPicked((was) => toggleHunk(picking.parsed, at.hunk, was));
    else if (change) setPicked((was) => toggleLine(was, change.index));
  };
  const send = async (): Promise<void> => {
    if (!picking || picking.reason !== null) return;
    const chosen = pickedLines(picking.parsed, picked);
    const change = changeOf(row());
    const under = change ? [change.index] : [];
    const lines = chosen.length ? chosen : under;
    if (!lines.length) return;
    const done = await attempt(dialogs, `Could not ${stageVerb(file.side).toLowerCase()}`, async () => {
      const outcome = stageOutcome(await link.request('stage-project-git-lines', file.id, file.folder, file.path, file.side, picking.diffId, lines));
      if (!outcome.ok) throw new Error(outcome.error);
    });
    if (done) dialogs.notice(`${linesLabel(file.side, lines.length)}: done`);
    onDone(true);
  };
  return { picked, flip, send };
}

export function LinesPane(props: LinesPaneProps): ReactNode {
  const { file, focused, onDone } = props;
  const loaded = useSideDiff(file);
  const picking = useMemo(() => (loaded.data === undefined ? null : pickingOf(loaded.data)), [loaded.data]);
  const at = useRef<string | null>(null);
  const rows = picking?.rows ?? [];
  const picks = usePicks(props, picking, () => rows.find((row) => row.key === at.current));
  useKeys(focused, [
    { key: 'space', label: 'pick line', run: () => picks.flip(false) },
    { key: 'h', label: 'pick hunk', run: () => picks.flip(true) },
    { key: 'return', label: stageVerb(file.side).toLowerCase(), run: () => void picks.send() },
    { key: 'escape', label: 'back', run: () => onDone(false) },
  ]);
  return (
    <State of={loaded}>
      {() => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          {picking?.reason ? <Message text={picking.reason} tone="warning" /> : null}
          <List items={rows} keyOf={(row) => row.key} row={(row) => rowOf(row, picks.picked)} focused={focused} onSelect={(row) => (at.current = row.key)} empty="No changes" />
        </box>
      )}
    </State>
  );
}
