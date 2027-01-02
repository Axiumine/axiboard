// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change a session started with IDE emulation wants to make to a file: accept it, as it is or with its text edited,
// take some of its changes alone, reject it, or save a text to the file and answer later. The first answer wins, here,
// on a phone or in a window. The one view of a change: the panel beside a terminal draws it too (side-panel.tsx).
// An accept is "a" and then Enter (ui/prepared.tsx), and is not taken of a change that cannot be shown to its end.
import { lineDiff } from '@axiboard/shared/git-line-diff';
import type { PendingDiff } from '@axiboard/shared/ide-diffs';
import type { BoxRenderable } from '@opentui/core';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { cutDiff } from '../../ui/diff-split';
import { inSight, useSettled } from '../../ui/guards';
import { escapeIsHeld, useKeys, useLoaded, useShell, type Shell } from '../../ui/hooks';
import { DiffView, List, Message, State, type DiffViewProps, type ListRow } from '../../ui/kit';
import { asTyped } from '../../ui/line-endings';
import { sourceText } from '../../ui/plain-text';
import { Prepared, usePrepared, type Yes } from '../../ui/prepared';
import { attempt } from '../attempt';
import { createKept } from '../files/kept';
import { ChunkPicker } from '../terminal/chunk-picker';
import { answerDiff } from '../terminal/chunks';
import { ANSWERED, pendingOf, saveOnly } from './save-only';

/** The two versions of a file as the diff the viewer draws; empty when they are the same or too far apart. */
export function unifiedDiff({ oldFilePath, oldContent, newContent }: Pick<PendingDiff, 'oldFilePath' | 'oldContent' | 'newContent'>): string {
  const lines = lineDiff(oldContent, newContent).filter((line) => line.kind !== 'meta');
  if (!lines.length) return '';
  return [`--- a/${oldFilePath}`, `+++ b/${oldFilePath}`, ...lines.map((line) => line.text)].join('\n') + '\n';
}

/** Said where an accept is not taken because not all of the change can be read here. */
const NOT_WHOLE = 'That yes is not taken: the change is too large to be shown whole. Press e to read the proposed file and accept it.';

/** Whether the diff on screen has all of the change: not one cut at its end, nor one with too many changes to draw. */
function shownWhole(diff: PendingDiff): boolean {
  if (lineDiff(diff.oldContent, diff.newContent).some((line) => line.kind === 'meta')) return false;
  return cutDiff(sourceText(unifiedDiff(diff))).word === null;
}

const diffRow = (diff: PendingDiff): ListRow => ({ title: diff.oldFilePath, detail: diff.tabName, mark: '±', tone: 'warning' });

/** What was saved to the file of a change that still waits, by its id: an accept sends it, as the window's does. */
const useEdited = createKept<Readonly<Record<string, string>>>();

interface Answering {
  /** What an accept sends: what is proposed, or what was made of it. */
  readonly textOf: (diff: PendingDiff) => string;
  readonly accept: (diff: PendingDiff) => Promise<void>;
  readonly reject: (diff: PendingDiff) => Promise<void>;
  readonly edit: (diff: PendingDiff) => Promise<void>;
  readonly save: (diff: PendingDiff) => Promise<void>;
}

/** One try of "save only"; true when the user goes on writing. A saved text is said, and kept for the accept. */
async function trySave(shell: Pick<Shell, 'link' | 'dialogs'>, diff: PendingDiff, { text, base, keep }: { text: string; base: string; keep: () => void }): Promise<boolean> {
  let again = false;
  await attempt(shell.dialogs, async () => {
    const outcome = await saveOnly(shell, diff, { text, base });
    again = outcome === 'keep';
    if (outcome !== 'saved') return;
    keep();
    shell.dialogs.notice('Saved!');
  });
  return again;
}

function useAnswer(reload: () => void): Answering {
  const shell = useShell();
  const { link, dialogs } = shell;
  const [edited, setEdited] = useEdited('edited', () => ({}));
  const textOf = (diff: PendingDiff): string => edited[diff.diffId] ?? diff.newContent;
  const done = async (diff: PendingDiff, text: string | null): Promise<void> => {
    await attempt(dialogs, async () => {
      if (!(await answerDiff(link, diff, text)).ok) dialogs.notice(ANSWERED);
    });
    reload();
  };
  // A field holds lines with LF alone: a file with CRLF keeps its own, and a text left as it was keeps every end.
  const asked = async (diff: PendingDiff, asking: { title: string; verb: 'save' | 'accept'; initial?: string }): Promise<string | null> => {
    const text = await dialogs.prompt({ initial: textOf(diff), ...asking, multiline: true });
    return text === null ? null : asTyped(text, textOf(diff));
  };
  const save = async (diff: PendingDiff, initial: string): Promise<void> => {
    const text = await asked(diff, { title: 'Save to the file, without answering', initial, verb: 'save' });
    if (text === null) return;
    const keep = (): void => setEdited((was) => ({ ...was, [diff.diffId]: text }));
    if (await trySave(shell, diff, { text, base: edited[diff.diffId] ?? diff.oldContent, keep })) await save(diff, text);
    else reload();
  };
  return {
    textOf,
    accept: (diff) => done(diff, textOf(diff)),
    reject: (diff) => done(diff, null),
    edit: async (diff) => {
      const text = await asked(diff, { title: 'Edit the proposed file, and accept it', verb: 'accept' });
      if (text !== null) await done(diff, text);
    },
    save: (diff) => save(diff, textOf(diff)),
  };
}

/** Fewer rows than this show nothing of a change. */
const LEAST_DIFF = 3;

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
  const loaded = useLoaded('diffs', pendingOf, ['mcp-open-diff', 'mcp-diff-resolved', 'mcp-close-tab', 'mcp-close-all-diffs', 'process-exited', 'session-detected', 'session-forked']);
  const [selected, setSelected] = useState<string | null>(target.focusOn?.['diffId'] ?? null);
  const diffs = (loaded.data ?? []).filter((diff) => !target.sessionId || diff.sessionId === target.sessionId);
  return { loaded, diffs, diff: diffs.find(({ diffId }) => diffId === selected) ?? diffs[0], select: setSelected };
}

interface Acting {
  readonly diff: PendingDiff;
  readonly answer: Answering;
  readonly choose: () => void;
  /** Says why a yes is not taken. */
  readonly refuse: (why: string) => void;
  /** A key takes it now. */
  readonly settled: boolean;
  /** The accept that waits for Enter. */
  readonly prepared: Yes;
}

/** What may be done to the change on screen: nothing for a moment after it came or slid under the keys. */
function answerKeys({ diff, answer, choose, refuse, settled, prepared }: Acting): KeyBinding[] {
  const once = (run: () => unknown) => (): void => {
    if (settled) run();
  };
  // What says yes to the change is run only when all of it can be read here.
  const ifWhole = (yes: () => void): void => {
    if (shownWhole({ ...diff, newContent: answer.textOf(diff) })) yes();
    else refuse(NOT_WHOLE);
  };
  return [
    { key: 'a', label: 'accept', run: once(() => ifWhole(() => prepared.prepare(`Accept the change of ${diff.tabName}?`, () => void answer.accept(diff)))) },
    { key: 'r', label: 'reject', run: once(() => void answer.reject(diff)) },
    { key: 'e', label: 'edit', run: once(() => void answer.edit(diff)) },
    { key: 'c', label: 'choose changes', run: once(() => ifWhole(choose)) },
    { key: 's', label: 'save only', run: once(() => void answer.save(diff)) },
  ];
}

/** Escape leaves the panel for its terminal; while the find of the diff is open, it is the find's own. */
function useLeave(focused: boolean, leave: (() => void) | undefined): void {
  const back = (go: () => void): KeyBinding => ({
    key: 'escape',
    label: 'terminal',
    run: () => {
      if (!escapeIsHeld()) go();
    },
  });
  useKeys(focused, leave ? [back(leave)] : []);
}

interface ShownProps {
  readonly diffs: readonly PendingDiff[];
  readonly diff: PendingDiff;
  /** What an accept sends now. */
  readonly text: string;
  readonly focused: boolean;
  /** The list of the files has the arrows, not the diff. */
  readonly listed: boolean;
  readonly select: (diffId: string) => void;
  readonly prepared: Yes;
  /** Around the change itself. */
  readonly change: RefObject<BoxRenderable | null>;
}

/** The files that wait, and the change of the one chosen. */
function Shown({ diffs, diff, text, focused, listed, select, prepared, change }: ShownProps): ReactNode {
  const many = diffs.length > 1;
  // `f` in the diff goes to the next change that waits.
  const step = (direction: 1 | -1): void => {
    const next = diffs.at((diffs.indexOf(diff) + direction) % diffs.length);
    if (next) select(next.diffId);
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <box flexDirection="column" height={Math.min(diffs.length, 5)} flexShrink={0}>
        <List items={diffs} keyOf={(one) => one.diffId} row={diffRow} focused={focused && listed} selected={diff.diffId} onSelect={(one) => select(one.diffId)} />
      </box>
      {text === diff.newContent ? null : <Message text="Saved with your edits: a sends them." />}
      <Prepared yes={prepared} />
      <box ref={change} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        <Change key={diff.diffId} diff={{ ...diff, newContent: text }} focused={focused && !listed} onFile={many ? step : undefined} />
      </box>
    </box>
  );
}

interface ChangesProps extends ViewProps {
  /** In the panel beside a terminal: gives the keyboard back to it. */
  readonly leave?: (() => void) | undefined;
}

export function ChangesView({ target, focused, leave }: ChangesProps): ReactNode {
  const { loaded, diffs, diff, select } = usePending(target);
  const answer = useAnswer(loaded.reload);
  const [pane, setPane] = useState<'list' | 'diff'>('diff');
  const [choosing, setChoosing] = useState<string | null>(null);
  // A change that just came, or slid under the keys as another was answered, takes no answer for a moment.
  const settled = useSettled(diffs.map(({ diffId }) => diffId).join('\n'));
  const chosen = diffs.find(({ diffId }) => diffId === choosing);
  useLeave(focused && !chosen, leave);
  // The change on screen, with the text an accept sends.
  const change = useRef<BoxRenderable>(null);
  const prepared = usePrepared(diff ? `${diff.diffId}\n${answer.textOf(diff)}` : '', focused && !chosen, () => inSight(change.current, LEAST_DIFF));
  const { dialogs } = useShell();
  const refuse = (why: string): void => dialogs.notice(why, 'error');
  const keys: KeyBinding[] = diff ? answerKeys({ diff, answer, choose: () => setChoosing(diff.diffId), refuse, settled, prepared }) : [];
  const many = diffs.length > 1;
  if (many) keys.push({ key: 'tab', label: 'files or diff', run: () => setPane(pane === 'diff' ? 'list' : 'diff') });
  if (chosen) return <ChunkPicker key={chosen.diffId} diff={chosen} text={answer.textOf(chosen)} focused={focused} close={() => setChoosing(null)} />;
  const listed = many && pane === 'list';
  return (
    <State of={loaded}>
      {() =>
        diff ? (
          <>
            <AnswerKeys focused={focused} bindings={keys} />
            <Shown diffs={diffs} diff={diff} text={answer.textOf(diff)} focused={focused} listed={listed} select={select} prepared={prepared} change={change} />
          </>
        ) : (
          <Message text="No change waits for your answer." />
        )
      }
    </State>
  );
}
