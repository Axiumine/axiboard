// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files changed between two revisions, as a tree or a list, and beside them the diff of the one under the cursor,
// with the desktop's actions on a file and its code review.
import type { FileChange } from '@axiboard/shared/remote/dto-git';
import { splitVcsId } from '@axiboard/shared/vcs-id';
import { useMemo, useState, type ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import { useLoaded, useShell } from '../../ui/hooks';
import { List } from '../../ui/list';
import { Split } from '../../ui/split';
import { Message } from '../../ui/state';
import { whoKeys } from '../agents/file-agents';
import { AllDiffs } from './all-diffs';
import { FileAtRevision } from './file-at-revision';
import { openFileMenu, type FileMode } from './file-actions';
import { fileListRow, fileRows, filesInOrder, type FileRow, type TreeShape } from './file-rows';
import { useFilesKeys } from './files-keys';
import { graphSettings, readSettings, type GraphSettings } from './graph-settings';
import { useReview, type Review } from './review';
import { RevisionDiff } from './revision-diff';

type Range = Pick<FilesPaneProps, 'id' | 'folder' | 'from' | 'to'>;

/** Which side has the keyboard, and what the right one shows of the file. */
interface View {
  readonly side: 'left' | 'right';
  readonly mode: FileMode;
}

export interface FileRecord {
  /** Under what a code review of these files is kept: the commit's hash, or `from..to`. */
  readonly review: string;
  /** Resets a file to the commit; only for a commit of the History. */
  readonly reset: ((path: string) => void) | null;
}

export interface FilesPaneProps {
  readonly id: string;
  readonly folder: string;
  readonly from: string;
  readonly to: string | null;
  readonly files: readonly FileChange[];
  readonly focused: boolean;
  /** What stands above the list of files. */
  readonly head?: ReactNode;
  readonly record: FileRecord;
  /** The user leaves. */
  readonly onClose: () => void;
}

/** The side of the diff: what changed, what changed against the working file, or the whole file at its revision. */
function Beside({ file, files, range, mode, focused, onFile }: Readonly<{ file: FileChange; files: readonly FileChange[]; range: Range; mode: FileMode; focused: boolean; onFile: (direction: 1 | -1) => void }>): ReactNode {
  if (mode === 'all') return <AllDiffs key={`${range.from}\n${range.to}`} range={range} files={files} focused={focused} />;
  // A deleted file is whole only before the change.
  const revision = file.status === 'deleted' ? range.from : range.to;
  if (mode === 'whole' && revision !== null) return <FileAtRevision key={`${revision}\n${file.path}`} id={range.id} folder={range.folder} revision={revision} path={file.path} focused={focused} />;
  const to = mode === 'working' ? null : range.to;
  return <RevisionDiff key={`${to}\n${file.path}`} asked={{ ...range, to, path: file.path, oldPath: file.oldPath, status: file.status }} focused={focused} onFile={onFile} />;
}

/** What holds until the preferences are read. */
const DEFAULTS = graphSettings(undefined);

/** The tree or the list, as the settings say until `turn`; and the folders closed. */
function useShape(settings: GraphSettings): TreeShape & { readonly turn: () => void; readonly fold: (folder: string) => void } {
  const [turned, setTurned] = useState<boolean | null>(null);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const tree = turned ?? settings.tree;
  return {
    tree,
    compact: settings.compact,
    closed,
    turn: () => setTurned(!tree),
    fold: (folder) =>
      setClosed((was) => {
        const next = new Set(was);
        if (!next.delete(folder)) next.add(folder);
        return next;
      }),
  };
}

/** The file under the cursor: the row it is on, and the file shown beside, which a folder's row leaves as it was. */
function useCursorFile(files: readonly FileChange[], shape: TreeShape) {
  const [at, setAt] = useState<string | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const { tree, compact, closed } = shape;
  // A commit may change thousands of files, and this is drawn at each move of the cursor.
  const rows = useMemo(() => fileRows(files, { tree, compact, closed }), [files, tree, compact, closed]);
  const order = useMemo(() => filesInOrder(files, { tree, compact, closed }), [files, tree, compact, closed]);
  const file = files.find((one) => one.path === path) ?? order[0];
  const selected = at ?? (file && `file:${file.path}`);
  const to = (next: FileChange): void => {
    setPath(next.path);
    setAt(`file:${next.path}`);
  };
  const on = (row: FileRow): void => {
    if (row.kind === 'file') to(row.file);
    else setAt(row.key);
  };
  /** To the next or previous file, whose diff `seen` is then told of. */
  const step = (direction: 1 | -1, seen: (path: string) => void): void => {
    const next = order.at((order.findIndex((one) => one === file) + direction) % order.length);
    if (next) {
      to(next);
      seen(next.path);
    }
  };
  return { rows, file, selected, current: rows.find((row) => row.key === selected), on, to, step };
}

/** The desktop's menu of a file, and what it does. */
function useFileMenu(props: FilesPaneProps, review: Review, show: (file: FileChange, mode: FileMode) => void, hidden: GraphSettings['fileActions']): (file: FileChange) => void {
  const { link, dialogs, navigation } = useShell();
  const copy = useCopy();
  const { id, folder, to, record } = props;
  const { reset } = record;
  const who = useWho(folder);
  return (file) => {
    const done = review.reviewed.has(file.path);
    const open = (): void => {
      review.viewed(file.path);
      navigation.open('files.editor', { projectId: splitVcsId(id).projectId, folder, focusOn: { path: file.path } });
    };
    void openFileMenu(dialogs, file, {
      folder,
      show: (mode) => show(file, mode),
      whole: link.has('get-git-graph-file-at-revision') && (file.status === 'deleted' || to !== null),
      working: to !== null,
      open,
      review: review.active ? { done, mark: () => review.mark(file.path, !done) } : null,
      reset: reset && (() => reset(file.path)),
      copy: (text) => {
        copy(text);
      },
      who: who(file),
      hidden,
    });
  };
}

/** "Who changed it" of a file of the folder, where the computer can tell. */
function useWho(folder: string): (file: FileChange) => (() => void) | null {
  const { link, navigation } = useShell();
  return (file) => (link.has('get-file-sessions') ? () => whoKeys(navigation, `${folder}/${file.path}`).run() : null);
}

function reviewedText(files: readonly FileChange[], review: Review): string {
  return `Code review: ${files.filter((file) => review.reviewed.has(file.path)).length} of ${files.length} reviewed`;
}

interface Keyed {
  readonly props: FilesPaneProps;
  readonly view: View;
  readonly set: (change: Partial<View>) => void;
  readonly shape: ReturnType<typeof useShape>;
  readonly cursor: ReturnType<typeof useCursorFile>;
  readonly review: Review;
  /** Gives the diff of a file the keyboard. */
  readonly show: (file: FileChange, mode: FileMode) => void;
  readonly menu: (file: FileChange) => void;
}

/** The keys of the pane, and what each does with the file in front. */
function usePaneKeys({ props, view, set, shape, cursor, review, show, menu }: Keyed): void {
  const { link } = useShell();
  const who = useWho(props.folder);
  const { file, current } = cursor;
  const onCurrent = (run: (shown: FileChange) => void) => (): void => {
    if (current?.kind === 'file') run(current.file);
  };
  useFilesKeys({
    focused: props.focused,
    side: view.side,
    mode: view.mode,
    canWhole: link.has('get-git-graph-file-at-revision'),
    canWorking: props.to !== null,
    reviewing: review.active,
    list: () => set({ side: 'left' }),
    enter: () => {
      if (file) show(file, view.mode);
    },
    show: (mode) => {
      // The diffs of every file are read there: the keyboard goes with them.
      set(mode === 'all' ? { mode, side: 'right' } : { mode });
      if (file && mode !== 'diff') review.viewed(file.path);
    },
    close: props.onClose,
    menu: onCurrent(menu),
    turnTree: shape.turn,
    review: review.toggle,
    mark: onCurrent((shown) => review.mark(shown.path, !review.reviewed.has(shown.path))),
    who: current?.kind === 'file' ? who(current.file) : null,
  });
}

/** The rows of the files shown at least, under a long head. */
const LEAST_FILES = 5;

interface FileListProps {
  readonly head: ReactNode;
  readonly files: readonly FileChange[];
  readonly cursor: ReturnType<typeof useCursorFile>;
  readonly review: Review;
  readonly focused: boolean;
  readonly onOpen: (row: FileRow) => void;
  readonly onMenu: (file: FileChange) => void;
}

/** What stands above, how far the review is, and the files. */
function FileList({ head, files, cursor, review, focused, onOpen, onMenu }: FileListProps): ReactNode {
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {/* On a small screen what stands above is cut, and the files keep their rows. */}
      <box flexDirection="column" flexShrink={1} overflow="hidden">
        {head}
      </box>
      {review.active ? <Message text={reviewedText(files, review)} tone="info" /> : null}
      <box flexDirection="column" flexGrow={1} minHeight={LEAST_FILES}>
        <List
          items={cursor.rows}
          keyOf={(row) => row.key}
          row={(row) => fileListRow(row, review)}
          focused={focused}
          selected={cursor.selected}
          onSelect={cursor.on}
          onOpen={onOpen}
          onMenu={(row) => {
            if (row.kind === 'file') onMenu(row.file);
          }}
          empty="No files changed"
        />
      </box>
    </box>
  );
}

export function FilesPane(props: FilesPaneProps): ReactNode {
  const { id, folder, from, to, files, focused, head, record } = props;
  const [view, setView] = useState<View>({ side: 'left', mode: 'diff' });
  const set = (change: Partial<View>): void => setView((was) => ({ ...was, ...change }));
  const settings = useLoaded('git-files-view', readSettings).data ?? DEFAULTS;
  const shape = useShape(settings);
  const cursor = useCursorFile(files, shape);
  const review = useReview(id, folder, record.review);
  const { file } = cursor;
  /** A file looked at is reviewed. */
  const show = (shown: FileChange, mode: FileMode): void => {
    cursor.to(shown);
    set({ side: 'right', mode });
    review.viewed(shown.path);
  };
  const menu = useFileMenu(props, review, show, settings.fileActions);
  usePaneKeys({ props, view, set, shape, cursor, review, show, menu });
  const open = (row: FileRow): void => {
    if (row.kind === 'folder') shape.fold(row.folder);
    else show(row.file, view.mode);
  };
  const left = <FileList head={head} files={files} cursor={cursor} review={review} focused={focused && view.side === 'left'} onOpen={open} onMenu={menu} />;
  const right = file ? <Beside file={file} files={files} range={{ id, folder, from, to }} mode={view.mode} focused={focused && view.side === 'right'} onFile={(direction) => cursor.step(direction, review.viewed)} /> : null;
  return <Split side={view.side} onSide={(side) => set({ side })} ratio={0.45} left={left} right={right} />;
}
