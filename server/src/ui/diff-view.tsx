// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The differences, of one file or of many, as every screen shows them, with OpenTUI's diff: line numbers, a sign as well
// as a colour on each changed line, one column or side by side. A file with no line to show says what changed of it, and
// a file in conflict shows git's diff of the two sides.
//
//   <DiffView diff={whatGitDiffGives} path={file} focused={focused} />
//
// With the keyboard: the arrows, page keys, j k g G scroll; `/` finds (enter or down the next, up the one before,
// escape closes); `]` and `[` go to the next and previous change; `f` and `F` to the next and previous file, of the
// diff or, with one file, through `onFile`; `v` turns the layout (diff-layout.ts). While the find line is open it holds
// Escape: a view that binds Escape beside a diff asks escapeIsHeld() first. A view adds keys of its own with `keys`,
// and learns from `place` which file and line are in front.
import { pathToFiletype, type ScrollBoxRenderable } from '@opentui/core';
import { useMemo, useRef, type ReactNode } from 'react';
import type { KeyBinding } from './contract';
import { turnDiffLayout, useDiffLayout, type DiffLayout } from './diff-layout';
import { blocksOf, changesOf, marksOf, placeAt, type DiffBlock, type DiffPlace } from './diff-model';
import { useDiffFind, useDiffJumps, type DiffFind, type DiffJumps } from './diff-nav';
import { cutDiff, splitDiff } from './diff-split';
import { useHoldsEscape, useKeys } from './hooks';
import { nameText, sourceText } from './plain-text';
import { Scroll } from './scroll';
import { Message } from './state';
import { useSyntaxStyle } from './syntax';
import { TextField } from './text-field';
import { useTheme, type Theme } from './theme';
import { useWidth } from './use-width';

export type { DiffPlace };

export interface DiffViewProps {
  /** The text `git diff` gives, of one file or of many. */
  readonly diff: string;
  /** The file of a diff that does not name it, for its highlighting. */
  readonly path?: string | undefined;
  readonly focused: boolean;
  /** For a diff of one file out of a list: `f` and `F` move in the list. */
  readonly onFile?: ((direction: 1 | -1) => void) | undefined;
  /** More keys, of the view around it; `place` says the file and line in front, as to open it there. */
  readonly keys?: ((place: () => DiffPlace | null) => readonly KeyBinding[]) | undefined;
}

interface FileProps {
  readonly block: DiffBlock;
  readonly layout: DiffLayout;
  readonly marks: string | null;
}

function Hunks({ block, layout }: Readonly<Omit<FileProps, 'marks'>>): ReactNode {
  const theme = useTheme();
  const style = useSyntaxStyle();
  const filetype = pathToFiletype(block.path);
  const highlight = filetype ? { filetype } : {};
  return <diff diff={block.diff} view={layout} syntaxStyle={style} {...highlight} fg={theme.text} addedBg={theme.addedBg} removedBg={theme.removedBg} addedSignColor={theme.ok} removedSignColor={theme.danger} lineNumberFg={theme.muted} showLineNumbers wrapMode="none" />;
}

/** The colour of a line of a combined diff: the signs say the same, so that it is not told by colour alone. */
function colorOfLine(theme: Theme, line: string): string {
  if (line.startsWith('@@')) return theme.info;
  const signs = line.slice(0, 2);
  if (signs.includes('+')) return theme.ok;
  return signs.includes('-') ? theme.danger : theme.text;
}

/** A diff of two sides at once, which OpenTUI does not draw: git's lines, one a row, after the column of the marks. */
function Combined({ block }: Readonly<{ block: DiffBlock }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0}>
      {block.rows.map((row, at) => {
        const line = row.texts.join('');
        return (
          <text key={at} flexShrink={0} wrapMode="none" fg={colorOfLine(theme, line)}>
            {` ${line}`}
          </text>
        );
      })}
    </box>
  );
}

/** The rows of a file. The marks stand over the first column, which is empty. */
function FileRows({ block, layout, marks }: FileProps): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0}>
      {block.combined ? <Combined block={block} /> : <Hunks block={block} layout={layout} />}
      {marks === null ? null : (
        <text position="absolute" left={0} top={0} width={1} wrapMode="none" fg={theme.accent}>
          {marks}
        </text>
      )}
    </box>
  );
}

/** One line for the name and one for what the header says, none wraps: the model counts the lines (diff-model.ts). The
 * name is cleaned here too, as one git quoted is read back into its bytes, a new line too; the rest comes from the
 * cleaned text. */
function FileDiff({ block, layout, marks }: FileProps): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0}>
      {block.path ? (
        <text fg={theme.accent} wrapMode="none" truncate>
          <b>{nameText(block.path)}</b>
        </text>
      ) : null}
      {block.note ? (
        <text fg={theme.info} wrapMode="none" truncate>
          {block.note}
        </text>
      ) : null}
      {block.rows.length ? <FileRows block={block} layout={layout} marks={marks} /> : null}
      {block.raw ? (
        <text fg={theme.muted} wrapMode="none">
          {block.raw}
        </text>
      ) : null}
    </box>
  );
}

function FindLine({ query, find, focused }: Readonly<{ query: string; find: DiffFind; focused: boolean }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="row" flexShrink={0}>
      <text fg={theme.muted} flexShrink={0}>
        {'Find '}
      </text>
      <TextField value={query} onChange={find.write} focused={focused} />
      <text fg={theme.muted} flexShrink={0}>{` ${find.count} `}</text>
    </box>
  );
}

interface ViewKeys {
  readonly focused: boolean;
  readonly blocks: readonly DiffBlock[];
  readonly layout: DiffLayout;
  readonly find: DiffFind;
  readonly jumps: DiffJumps;
  readonly onFile: DiffViewProps['onFile'];
  readonly extra: DiffViewProps['keys'];
}

function fileKeys({ blocks, jumps, onFile }: ViewKeys): KeyBinding[] {
  const many = blocks.length > 1;
  if (!many && !onFile) return [];
  const go = (direction: 1 | -1): void => {
    if (many) {
      jumps.jump(
        blocks.map((block) => block.top),
        { direction, pastTop: true },
      );
    } else onFile?.(direction);
  };
  return [
    { key: 'f', label: 'next file', run: () => go(1) },
    { key: 'shift+f', label: 'previous file', run: () => go(-1) },
  ];
}

const ownKeys = ({ extra, blocks, jumps }: ViewKeys): readonly KeyBinding[] => (extra ? extra(() => placeAt(blocks, jumps.from())) : []);

function useViewKeys(view: ViewKeys): void {
  const { focused, blocks, layout, find, jumps } = view;
  const finding = find.query !== null;
  const change = (direction: 1 | -1): void => jumps.jump(changesOf(blocks), { direction, above: 2 });
  useKeys(focused && !finding, [
    { key: '/', label: 'find', run: find.open },
    { key: 'ctrl+f', run: find.open },
    ...ownKeys(view),
    { key: ']', label: 'next change', run: () => change(1) },
    { key: '[', label: 'previous change', run: () => change(-1) },
    ...fileKeys(view),
    { key: 'v', label: layout === 'split' ? 'one column' : 'side by side', run: turnDiffLayout },
  ]);
  useKeys(focused && finding, [
    { key: 'return', label: 'next', run: () => find.step(1) },
    { key: 'down', run: () => find.step(1) },
    { key: 'up', label: 'previous', run: () => find.step(-1) },
    { key: 'escape', label: 'close', run: find.close },
  ]);
  useHoldsEscape(focused && finding);
}

export function DiffView({ diff, path = '', focused, onFile, keys }: DiffViewProps): ReactNode {
  const { ref, width, measure } = useWidth();
  const layout = useDiffLayout(width);
  // A file's lines are others' text: no escape sequence or control character of theirs reaches the screen. Every caller
  // gives the diff as it is.
  const { shown, word } = useMemo(() => cutDiff(sourceText(diff)), [diff]);
  const blocks = useMemo(() => blocksOf(splitDiff(shown), layout, path), [shown, layout, path]);
  const box = useRef<ScrollBoxRenderable>(null);
  const jumps = useDiffJumps(box, blocks);
  const find = useDiffFind(blocks, jumps);
  useViewKeys({ focused, blocks, layout, find, jumps, onFile, extra: keys });
  const finding = find.query !== null;
  return (
    <box ref={ref} onSizeChange={measure} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {find.query === null ? null : <FindLine query={find.query} find={find} focused={focused} />}
      {blocks.length ? (
        <Scroll box={box} focused={focused && !finding}>
          {blocks.map((block, at) => (
            <FileDiff key={`${at}:${block.path}`} block={block} layout={layout} marks={marksOf(block, jumps.at, find.found)} />
          ))}
          {word ? <Message text={word} tone="warning" /> : null}
        </Scroll>
      ) : (
        <Message text="No changes" />
      )}
    </box>
  );
}
