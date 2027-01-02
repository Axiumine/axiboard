// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Staging (or unstaging) hunks and lines of a file's diff: pick them with space, Shift and the arrows, or the mouse,
// then enter. An unstaged hunk can be discarded too, after a yes.
import { anchorAt, spanOf, type Span } from '@axiboard/shared/diff-comment-anchor';
import { canCommentLines, changedLineIndices, parseUnifiedDiff, type DiffHunk } from '@axiboard/shared/git-diff-model';
import { diffRows, lineMenu, linesLabel, pickedLines, stageOutcome, stageVerb, wholeFileOnlyReason, type DiffRow, type LineMenuEntry } from '@axiboard/shared/git-staging';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Choice, KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { useSideDiff, type FileAsked } from './diff-pane';
import { attempt } from './failure';
import { commentLabel } from './comment-model';
import { discardHunk } from './hunk-discard';
import { changeOf, LineRows } from './line-rows';
import { usePicks, type Picking, type Picks } from './use-picks';

export interface LinesPaneProps {
  /** Its side is 'staged' or 'unstaged': what is picked is unstaged or staged. */
  readonly file: FileAsked & { readonly side: 'staged' | 'unstaged' };
  readonly focused: boolean;
  /** Everything of this side went, or the user left. */
  readonly onDone: (changed: boolean) => void;
  /** Part of it went: the lists have something new to say. */
  readonly onChanged: () => void;
  /** Opens a comment on these lines, from the first to the last; without it there is none to write. */
  readonly onComment?: ((lines: { first: number; last: number; code: string }) => void) | undefined;
}

function pickingOf(data: { diff?: string | undefined; diffId?: string | undefined; truncated?: boolean | undefined }): Picking {
  const parsed = parseUnifiedDiff(data.diff ?? '');
  return { parsed, rows: diffRows(parsed), diffId: data.diffId ?? '', reason: wholeFileOnlyReason(parsed, data.truncated === true) };
}

/** Git's index line of a submodule or of a link, which hold no lines to write back. */
const NOT_A_FILE = /^index \S+ 1[26]0000$/;

interface Discardable {
  readonly asked: { readonly hunk: DiffHunk; readonly diffId: string };
  /** The diff has no other hunk. */
  readonly only: boolean;
}

/** The hunk of the row, when it can be discarded: of a tracked file's unstaged changes, whose lines can be picked. */
function discardable(side: 'staged' | 'unstaged', picking: Picking | null, row: DiffRow | undefined): Discardable | null {
  if (side !== 'unstaged' || !picking || picking.reason !== null || picking.parsed.isNew || picking.parsed.isDeleted) return null;
  if (picking.parsed.lines.some((line) => NOT_A_FILE.test(line))) return null;
  const hunk = row && row.kind !== 'meta' ? picking.parsed.hunks[row.hunk] : undefined;
  return hunk ? { asked: { hunk, diffId: picking.diffId }, only: picking.parsed.hunks.length === 1 } : null;
}

interface Doing {
  readonly props: LinesPaneProps;
  readonly picking: Picking | null;
  readonly picks: Picks;
  readonly reload: () => void;
  /** The row under the cursor. */
  readonly row: () => DiffRow | undefined;
}

/** Stages the lines, and discards the hunk of a row. */
function useActs({ props, picking, picks, reload, row }: Doing) {
  const { link, dialogs } = useShell();
  const { file, onDone, onChanged } = props;
  // One staging at a time, as on the desktop: a second enter would be refused for the diff the first one changed.
  const busy = useRef(false);
  const after = (): void => {
    onChanged();
    reload();
  };
  const send = async (lines: readonly number[]): Promise<void> => {
    if (busy.current || !picking || picking.reason !== null || !lines.length) return;
    busy.current = true;
    const done = await attempt(dialogs, `Could not ${stageVerb(file.side).toLowerCase()}`, async () => {
      const outcome = stageOutcome(await link.request('stage-project-git-lines', file.id, file.folder, file.path, file.side, picking.diffId, [...lines]));
      if (!outcome.ok) throw new Error(outcome.error);
    });
    busy.current = false;
    if (done) dialogs.notice(`${linesLabel(file.side, lines.length)}: done`);
    if (done && lines.length === changedLineIndices(picking.parsed).length) onDone(true);
    else after();
  };
  /** What is picked, or the line under the cursor when nothing is. */
  const chosen = (): number[] => {
    const marked = picking ? pickedLines(picking.parsed, picks.picked) : [];
    const change = changeOf(row());
    const under = change ? [change.index] : [];
    return marked.length ? marked : under;
  };
  const discard = async (at: DiffRow | undefined): Promise<void> => {
    const found = discardable(file.side, picking, at);
    if (!found || !(await discardHunk({ link, dialogs }, { id: file.id, folder: file.folder, path: file.path, ...found.asked }))) return;
    // With its only hunk gone, nothing of this side is left to show.
    if (found.only) onDone(true);
    else after();
  };
  return { send, chosen, discard };
}

type Acts = ReturnType<typeof useActs>;

/** What a comment would be on: the lines picked, else the line of `at`. null for lines of two hunks, undefined for none. */
function commented({ picking, picks }: Doing, at: DiffRow | undefined): Span | null | undefined {
  if (!picking || !canCommentLines(picking.parsed)) return undefined;
  const marked = pickedLines(picking.parsed, picks.picked);
  const own = at?.kind === 'line' ? [at.index] : [];
  const lines = marked.length ? marked : own;
  return lines.length ? spanOf(picking.parsed, lines) : undefined;
}

/** "Comment on Line", of the desktop's menu of a line. */
function commentChoices(doing: Doing, at: DiffRow): Choice[] {
  const span = commented(doing, at);
  if (!doing.props.onComment || span === undefined) return [];
  return [span ? { id: 'comment', title: commentLabel(span) } : { id: 'comment', title: 'Comment: select in one hunk', disabled: true }];
}

/** With what the lines are here: the diff the comment is written on is read anew, and the file may have changed. */
function comment(doing: Doing, at: DiffRow | undefined): void {
  const span = commented(doing, at);
  const anchor = span && doing.picking ? anchorAt(doing.picking.parsed, span.first, span.last) : null;
  if (span && anchor) doing.props.onComment?.({ first: span.first, last: span.last, code: anchor.code });
}

/** Does the entry of the lines that was chosen, if it is one of them. */
async function runEntry(entry: LineMenuEntry | undefined, picks: Picks, acts: Acts): Promise<void> {
  if (entry?.key === 'clear') picks.clear();
  else if (entry) await acts.send(entry.lines);
}

/** The menu of a line, as the desktop's right click on one. */
async function openMenu(doing: Doing, acts: Acts, at: DiffRow | undefined, choose: (choices: Choice[]) => Promise<string | null>): Promise<void> {
  const { picking, picks, props } = doing;
  if (!picking || picking.reason !== null || !at || at.kind === 'meta') return;
  const change = changeOf(at);
  const marked = pickedLines(picking.parsed, picks.picked).length > 0;
  const asked = { picked: picks.picked, index: change ? change.index : -1, hunk: at.hunk, side: props.file.side };
  // The line itself is offered only when it is a changed one, or others are picked.
  const entries: LineMenuEntry[] = lineMenu(picking.parsed, asked).filter((entry) => entry.key !== 'selection' || marked || change !== null);
  const discard = discardable(props.file.side, picking, at) ? [{ id: 'discard', title: 'Discard hunk…' }] : [];
  const id = await choose([...entries.map((entry) => ({ id: entry.key, title: entry.label, detail: 'hint' in entry ? entry.hint : '' })), ...discard, ...commentChoices(doing, at)]);
  if (id === 'discard') await acts.discard(at);
  if (id === 'comment') comment(doing, at);
  await runEntry(
    entries.find((entry) => entry.key === id),
    picks,
    acts,
  );
}

/** Where Shift and an arrow take the cursor, and what they pick on the way. */
function extendKeys(doing: Doing, move: (key: string) => void): KeyBinding[] {
  const { picking, picks, row } = doing;
  const step = (by: 1 | -1): void => {
    const from = row();
    if (!picking || !from) return;
    const to = picking.rows[picking.rows.indexOf(from) + by];
    if (!to) return;
    picks.extend(from, to);
    move(to.key);
  };
  return [
    { key: 'shift+up', label: 'select', run: () => step(-1) },
    { key: 'shift+down', label: 'select', run: () => step(1) },
    { key: 'shift+k', run: () => step(-1) },
    { key: 'shift+j', run: () => step(1) },
  ];
}

function useLineKeys(doing: Doing, move: (key: string) => void): (menu: DiffRow) => void {
  const { props, picking, picks, row } = doing;
  const { dialogs } = useShell();
  const acts = useActs(doing);
  const on = (run: (at: DiffRow) => void) => (): void => {
    const at = row();
    if (at) run(at);
  };
  const menuOf = (at: DiffRow | undefined): void => void openMenu(doing, acts, at, (choices) => dialogs.pick({ title: 'Lines', choices }));
  const discard = discardable(props.file.side, picking, row()) ? [{ key: 'd', label: 'discard hunk', run: () => void acts.discard(row()) }] : [];
  useKeys(props.focused, [
    { key: 'space', label: 'pick line', run: on(picks.flip) },
    { key: 'h', label: 'pick hunk', run: on(picks.hunk) },
    ...extendKeys(doing, move),
    { key: 'return', label: stageVerb(props.file.side).toLowerCase(), run: () => void acts.send(acts.chosen()) },
    { key: 'c', label: 'clear', run: picks.clear },
    ...discard,
    ...(props.onComment ? [{ key: 'm', label: 'comment', run: () => comment(doing, row()) }] : []),
    { key: '.', label: 'more', run: () => menuOf(row()) },
    { key: 'escape', label: 'back', run: () => props.onDone(false) },
  ]);
  return menuOf;
}

export function LinesPane(props: LinesPaneProps): ReactNode {
  const { file, focused } = props;
  const loaded = useSideDiff(file);
  const picking = useMemo(() => (loaded.data === undefined ? null : pickingOf(loaded.data)), [loaded.data]);
  const [selected, setSelected] = useState<string | null>(null);
  const rows = picking?.rows ?? [];
  const picks = usePicks(picking);
  const row = (): DiffRow | undefined => rows.find((one) => one.key === selected);
  const menu = useLineKeys({ props, picking, picks, reload: loaded.reload, row }, setSelected);
  const mouse = { press: picks.press, over: picks.drag, release: picks.release, menu };
  return (
    <State of={loaded}>
      {() => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          {picking?.reason ? <Message text={picking.reason} tone="warning" /> : null}
          <LineRows rows={rows} picked={picks.picked} focused={focused} selected={selected} onSelect={setSelected} mouse={mouse} />
        </box>
      )}
    </State>
  );
}
