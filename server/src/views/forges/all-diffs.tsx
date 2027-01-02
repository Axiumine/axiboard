// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every difference of a request on one page: a heading for each file with its diff under it, folded and unfolded, the
// next and previous file, and the viewed marks. `a` puts the same diffs in the diff view, which finds over all of them.
import { pathToFiletype, type ScrollBoxRenderable } from '@opentui/core';
import { parseUnifiedDiff } from '@axiboard/shared/git-diff-model';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { turnDiffLayout, useDiffLayout, type DiffLayout } from '../../ui/diff-layout';
import { cutDiff, MOST_LINES, splitDiff } from '../../ui/diff-split';
import { useKeys, useLoaded } from '../../ui/hooks';
import { Message, plainText, Scroll } from '../../ui/kit';
import { nameText, sourceText } from '../../ui/plain-text';
import { createStore, useStore, type Store } from '../../ui/store';
import { useSyntaxStyle } from '../../ui/syntax';
import { useTheme } from '../../ui/theme';
import { useWidth } from '../../ui/use-width';

/** The text of a file the forge gave no patch for, and why there is none when it stays empty. */
export interface ReadPatch {
  readonly patch: string;
  readonly note: string;
}

export interface DiffFile {
  readonly path: string;
  /** Its path before: the same, unless it was renamed. */
  readonly oldPath: string;
  /** Its hunks; '' when the forge gave none. */
  readonly patch: string;
  readonly insertions: number;
  readonly deletions: number;
  /** Why there is no diff to show, when there is none. */
  readonly note: string;
  /** Reads the text of a file the forge gave no patch for; null when there is nothing to read. */
  readonly read: (() => Promise<ReadPatch>) | null;
}

export type Viewed = Readonly<Record<string, 'VIEWED' | 'DISMISSED'>>;

export interface Marks {
  readonly store: Store<Viewed>;
  readonly set: (path: string, viewed: boolean) => void;
}

const NO_MARKS = createStore<Viewed>({});

/** One file's diff, as the forge wrote it: what draws it takes out what would change the screen. */
const textOf = ({ path, oldPath }: DiffFile, patch: string): string => {
  const ends = patch && !patch.endsWith('\n') ? '\n' : '';
  return `diff --git a/${oldPath} b/${path}\n--- a/${oldPath}\n+++ b/${path}\n${patch}${ends}`;
};

/** Every file as one diff, for the diff view. */
export const wholeDiff = (files: readonly DiffFile[]): string => files.map((file) => textOf(file, file.patch)).join('');

/** The files that are open at first, and with "expand all": those with a patch, as far as the terminal draws them quickly. */
function openable(files: readonly DiffFile[]): ReadonlySet<number> {
  const open = new Set<number>();
  let lines = 0;
  files.forEach((file, at) => {
    if (!file.patch) return;
    lines += file.patch.split('\n').length;
    if (lines <= MOST_LINES) open.add(at);
  });
  return open;
}

function Hunks({ text, path, note, layout }: Readonly<{ text: string; path: string; note: string; layout: DiffLayout }>): ReactNode {
  const theme = useTheme();
  const style = useSyntaxStyle();
  // A file's lines and names are others' words: plain text alone reaches the screen. A very long one is cut, as in the
  // diff view: every line of it is made, on screen or not.
  const { shown: cut, word } = cutDiff(sourceText(text));
  const shown =
    word === null
      ? cut
      : splitDiff(cut)
          .map((part) => part.diff)
          .join('');
  if (!parseUnifiedDiff(shown).hunks.length) return <Message text={note} />;
  const filetype = pathToFiletype(path);
  const highlight = filetype ? { filetype } : {};
  return (
    <>
      <diff flexShrink={0} diff={shown} view={layout} syntaxStyle={style} {...highlight} fg={theme.text} addedBg={theme.addedBg} removedBg={theme.removedBg} addedSignColor={theme.ok} removedSignColor={theme.danger} lineNumberFg={theme.muted} showLineNumbers wrapMode="none" />
      {word === null ? null : <Message text={word} tone="warning" />}
    </>
  );
}

function Lazy({ file, read, layout }: Readonly<{ file: DiffFile; read: () => Promise<ReadPatch>; layout: DiffLayout }>): ReactNode {
  const { data, error } = useLoaded(`all-diff ${file.path}`, read);
  // Not State: its box takes the height that is left, and here a file is as tall as its lines.
  if (data) return <Hunks text={textOf(file, data.patch)} path={file.path} note={data.note} layout={layout} />;
  return error ? <Message text={plainText(`Error: ${error}`)} tone="danger" /> : <Message text="Loading…" />;
}

function Body({ file, layout }: Readonly<{ file: DiffFile; layout: DiffLayout }>): ReactNode {
  if (file.patch) return <Hunks text={textOf(file, file.patch)} path={file.path} note={file.note} layout={layout} />;
  return file.read ? <Lazy file={file} read={file.read} layout={layout} /> : <Message text={file.note} />;
}

const MARKS_WORDS = { VIEWED: 'viewed', DISMISSED: 'viewed, changed since' };

function headingOf(file: DiffFile, viewed: Viewed): string {
  const name = nameText(file.oldPath === file.path ? file.path : `${file.oldPath} → ${file.path}`);
  const state = viewed[file.path];
  return [`${name}  +${file.insertions} -${file.deletions}`, state ? MARKS_WORDS[state] : ''].filter(Boolean).join(' · ');
}

interface FileProps {
  readonly file: DiffFile;
  readonly at: number;
  readonly here: boolean;
  readonly open: boolean;
  readonly viewed: Viewed;
  readonly layout: DiffLayout;
  readonly onPress: () => void;
}

function OneFile({ file, at, here, open, viewed, layout, onPress }: FileProps): ReactNode {
  const theme = useTheme();
  const mark = open ? '▾' : '▸';
  const cursor = here ? '› ' : '  ';
  return (
    <box id={`file-${at}`} flexDirection="column" flexShrink={0}>
      <box flexShrink={0} height={1} backgroundColor={here ? theme.selected : 'transparent'} onMouseDown={onPress}>
        <text wrapMode="none" truncate fg={here ? theme.selectedText : theme.accent}>{`${cursor}${mark} ${headingOf(file, viewed)}`}</text>
      </box>
      {open ? <Body file={file} layout={layout} /> : null}
    </box>
  );
}

export interface AllDiffsProps {
  readonly files: readonly DiffFile[];
  readonly focused: boolean;
  /** The viewed marks of a pull request; space turns one on or off. */
  readonly marks?: Marks | undefined;
  /** Opens the same diffs as one text, to find in them. */
  readonly onText: () => void;
}

/** The cursor and what is folded. */
function useFiles(files: readonly DiffFile[]) {
  // Counted once: it reads every line of every patch.
  const [first] = useState(() => openable(files));
  const [open, setOpen] = useState(first);
  const [at, setAt] = useState(0);
  const box = useRef<ScrollBoxRenderable>(null);
  useEffect(() => box.current?.scrollChildIntoView(`file-${at}`, { align: 'start' }), [at]);
  const step = (by: 1 | -1): void => setAt((was) => (was + by + files.length) % files.length);
  const toggle = (index: number): void => {
    setAt(index);
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(index)) next.add(index);
      return next;
    });
  };
  const expand = (): void => setOpen(openable(files));
  const collapse = (): void => setOpen(new Set<number>());
  const folded = files.filter((file) => file.patch).length - first.size;
  return { open, at, box, folded, step, toggle, expand, collapse };
}

export function AllDiffs({ files, focused, marks, onText }: AllDiffsProps): ReactNode {
  const viewed = useStore(marks?.store ?? NO_MARKS);
  const state = useFiles(files);
  const { ref, width, measure } = useWidth();
  const layout = useDiffLayout(width);
  const mark = (set: Marks['set']): void => {
    for (const { path } of files.slice(state.at, state.at + 1)) set(path, viewed[path] !== 'VIEWED');
  };
  useKeys(focused && files.length > 0, [
    { key: 'return', label: 'fold', run: () => state.toggle(state.at) },
    { key: 'f', label: 'next file', run: () => state.step(1) },
    { key: 'shift+f', label: 'previous file', run: () => state.step(-1) },
    { key: 'e', label: 'expand all', run: state.expand },
    { key: 'c', label: 'collapse all', run: state.collapse },
    { key: 'v', label: layout === 'split' ? 'one column' : 'side by side', run: turnDiffLayout },
    { key: 'a', label: 'find in one text', run: onText },
    ...(marks ? [{ key: 'space', label: 'viewed', run: () => mark(marks.set) }] : []),
  ]);
  const { folded } = state;
  return (
    <box ref={ref} onSizeChange={measure} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {folded > 0 ? <Message text={`Long diffs start folded (${folded}): return opens one.`} tone="warning" /> : null}
      {files.length ? (
        <Scroll box={state.box} focused={focused}>
          {files.map((file, at) => (
            <OneFile key={file.path} file={file} at={at} here={at === state.at} open={state.open.has(at)} viewed={viewed} layout={layout} onPress={() => state.toggle(at)} />
          ))}
        </Scroll>
      ) : (
        <Message text="No files changed." />
      )}
    </box>
  );
}
