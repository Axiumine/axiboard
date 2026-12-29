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

const changed = (row: DiffRow | null): row is Extract<DiffRow, { kind: 'line' }> => row?.kind === 'line' && (row.lineKind === 'add' || row.lineKind === 'remove');

function rowOf(row: DiffRow, picked: Picked): ListRow {
  if (row.kind === 'hunk') return { title: row.text, tone: 'info' };
  if (row.kind === 'meta') return { title: row.text, tone: 'muted' };
  if (!changed(row)) return { title: row.text, indent: 4 };
  return { title: row.text, mark: picked.has(row.index) ? '[x]' : '[ ]', tone: row.lineKind === 'add' ? 'ok' : 'danger' };
}

interface Picking {
  readonly parsed: ParsedDiff;
  readonly diffId: string;
  readonly reason: string | null;
}

/** Picks the lines and stages them. */
function usePicks({ file, onDone }: LinesPaneProps, picking: Picking | null, row: () => DiffRow | null) {
  const { link, dialogs } = useShell();
  const [picked, setPicked] = useState<Picked>(NO_PICKS);
  const flip = (hunk: boolean): void => {
    const at = row();
    if (!picking || at === null || at.kind === 'meta') return;
    if (hunk) setPicked((was) => toggleHunk(picking.parsed, at.hunk, was));
    else if (changed(at)) setPicked((was) => toggleLine(was, at.index));
  };
  const send = async (): Promise<void> => {
    const at = row();
    if (!picking || picking.reason !== null) return;
    const chosen = pickedLines(picking.parsed, picked);
    const lines = chosen.length ? chosen : changed(at) ? [at.index] : [];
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
  const picking = useMemo<Picking | null>(() => {
    if (loaded.data === undefined) return null;
    const parsed = parseUnifiedDiff(loaded.data.diff ?? '');
    return { parsed, diffId: loaded.data.diffId ?? '', reason: wholeFileOnlyReason(parsed, loaded.data.truncated === true) };
  }, [loaded.data]);
  const at = useRef<DiffRow | null>(null);
  const picks = usePicks(props, picking, () => at.current);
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
          <List items={picking ? diffRows(picking.parsed) : []} keyOf={(row) => row.key} row={(row) => rowOf(row, picks.picked)} focused={focused} onSelect={(row) => (at.current = row)} empty="No changes" />
        </box>
      )}
    </State>
  );
}
