// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changed files of a pull request, as React: the Files changed tab and
// each commit's files in the Commits tab (was prFilesHtml, prWireFiles,
// prPatchHtml and prFilesToolsHtml in tab.ts). Files as a tree or a list, a
// file opening its diff, a folder closing, Expand all and Collapse all, Tree
// and List, and the Viewed boxes of a pull request's own files.
//
// Rendered with no `live` (the tests, renderToStaticMarkup) the files are
// markup only. The view gives `live` the few things that are not the files'
// own: how to paint the detail again, to read a file's diff, to mark a file
// viewed. An open file is the row's own state; Expand all, Collapse all and a
// folder paint the detail again (the tree changes), as the legacy view did.
//
// A file GitHub gave no patch for may be text all the same: its diff is read
// (`live.loadDiff`) when the file opens, kept on the file, and shown when it
// comes, in whichever place shows the files by then.
import { useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';
import { flushSync } from 'react-dom';
import { pageDeps } from './page-deps';
import { pageHas } from './page-has';
import { Icon } from '../../ui/Icon';
import { usePaintStamp } from './paint-stamp';
import { gitDiffLines } from '../git-workspace/workspace';
import { Marked } from './search-marked';
import { prFileHit, prGlobMatches } from './search';
import type { Search } from './search';
import { PR_STATUS_LETTERS, picons, prFileRows, prNeedsTextDiff, prPlural, setPrFileView, prFileView } from './tab-model';
import type { Answer, FilesEntry, PrFile, PrFileRow, TextDiff } from './tab';

/** What the view gives the files besides the files. */
export type FilesLive = {
  /** The tree changed (Expand all, Collapse all, a folder): paint the detail again. */
  repaint(): void;
  /** Retry, when the files could not be read. */
  retry(): void;
  /** Tree or List was chosen (stored for every pull request): the other open ones change too. */
  onView(): void;
  /** A Viewed box was ticked or cleared. Without it a file has no Viewed box of its own to act on. */
  onViewed?: ((file: PrFile, on: boolean) => void) | undefined;
  /** Read a file's diff (a file GitHub gave no patch for). */
  loadDiff?: (file: PrFile) => Promise<TextDiff & Answer> | (TextDiff & Answer);
};

export type FilesProps = {
  entry: FilesEntry | null | undefined;
  /** The paths of the files whose diff is open: shared with the view, which keeps them across paints. */
  open?: Set<string> | undefined;
  view?: string;
  /** The folders closed: shared with the view. */
  closedFolders?: Set<string> | undefined;
  /** The files marked viewed, by path; null for files that have no Viewed box (a commit's). */
  viewed?: Record<string, string> | null;
  search?: Search | null;
  live?: FilesLive | undefined;
};

const NO_PATHS: Set<string> = new Set();

const icon = (name: string, size: number): ReactElement | null => <Icon svg={picons()[name]?.(size) ?? ''} />;

// --- A file's diff ---

/** A patch as it is drawn: in the editors' colours by the file's language, or as text on a page without gitDiffLines. */
function patchView(patch: string, filename: string): ReactElement {
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- gitDiffLines escapes every line of the patch
  if (pageHas.gitDiffLines) return <pre className="git-diff" dangerouslySetInnerHTML={{ __html: gitDiffLines(patch, { filename }) }} />;
  return <pre className="git-diff">{patch}</pre>;
}

/** What stands for the diff being read, or that could not be; null when neither is so. */
function diffReading(file: PrFile, onRetry: (() => void) | undefined): ReactElement | null {
  const read = file.textDiff;
  if (read?.loading && prNeedsTextDiff(file))
    return (
      <div className="pr-file-note">
        <span className="git-loading-dot"></span>Reading the file from GitHub…
      </div>
    );
  if (read?.error && prNeedsTextDiff(file)) {
    return (
      <div className="pr-file-note is-error">
        <span>{read.error}</span>
        <button type="button" className="ws-btn ws-btn--sm" data-act="diff-retry" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }
  return null;
}

const renamedOnly = (file: PrFile): boolean => file.status === 'renamed' && !file.insertions && !file.deletions;

/** Why there is no diff to show. */
function noDiffText(file: PrFile): string {
  const read = file.textDiff;
  if (file.tooLarge) return "This pull request's diffs are too large to show them all here.";
  if (renamedOnly(file)) return 'Renamed, nothing else changed.';
  if (read?.binary) return 'A binary file.';
  if (read?.tooLarge) return 'This file is too large to show its diff here.';
  if (read?.ok) return 'Its text did not change.';
  return 'A binary file, or a diff GitHub does not show.';
}

/** A file's diff: GitHub's patch, or the one read for it (file.textDiff), or why there is none. */
export function PrPatch({ file, onRetry }: Readonly<{ file: PrFile; onRetry?: (() => void) | undefined }>): ReactElement {
  const patch = file.patch || file.textDiff?.patch;
  if (patch) return patchView(patch, file.path);
  return diffReading(file, onRetry) ?? <div className="pr-file-note">{noDiffText(file)}</div>;
}

// --- The tools over the files ---

/** Expand all and Collapse all, then Tree and List; icons, named in their tooltips. */
export function FilesTools({ view, onExpandAll, onCollapseAll, onView }: Readonly<{ view: string; onExpandAll?: (() => void) | undefined; onCollapseAll?: (() => void) | undefined; onView?: ((view: string) => void) | undefined }>): ReactElement {
  const tool = (act: string, label: string, name: string, onClick?: () => void): ReactElement => (
    <button type="button" className="git-view-btn" data-act={act} title={label} aria-label={label} onClick={onClick}>
      {icon(name, 13)}
    </button>
  );
  const mode = (name: string, label: string, iconName: string): ReactElement => (
    <button type="button" className={`git-view-btn${view === name ? ' on' : ''}`} data-act="files-view" data-view={name} title={label} aria-label={label} aria-pressed={view === name} onClick={onView ? () => onView(name) : undefined}>
      {icon(iconName, 13)}
    </button>
  );
  return (
    <span className="pr-files-tools">
      <span className="git-view-toggle" role="group" aria-label="Diffs">
        {tool('files-expand-all', 'Expand all', 'expandAll', onExpandAll)}
        {tool('files-collapse-all', 'Collapse all', 'collapseAll', onCollapseAll)}
      </span>
      <span className="git-view-toggle" role="group" aria-label="Files view">
        {mode('tree', 'View as tree', 'tree')}
        {mode('list', 'View as list', 'list')}
      </span>
    </span>
  );
}

// --- A file ---

type RowProps = {
  index: number;
  file: PrFile;
  depth: number;
  tree: boolean;
  openPaths: Set<string>;
  viewed: Record<string, string> | null;
  search: Search | null;
  live?: FilesLive | undefined;
};

type FileDiff = { open: boolean; painted: boolean; toggle: () => void; retry: () => void };

/** A file GitHub gave no patch for: its diff is read once, kept on the file, and `onRead` runs when it comes. */
function askDiff(file: PrFile, live: FilesLive | undefined, onRead: () => void): void {
  if (!live?.loadDiff || !prNeedsTextDiff(file)) return;
  const loadDiff = live.loadDiff;
  if (!file.textDiff) {
    file.textDiff = { loading: true };
    file.textDiffRead = Promise.resolve(loadDiff(file)).then((result) => {
      const got = maybe(result);
      file.textDiff = got?.ok ? got : { error: got?.error || 'The diff could not be read.' };
    });
  }
  // Painted when it comes, before the answer is let go (the legacy view painted the diff from the same callback).
  if (file.textDiff.loading) void file.textDiffRead?.then(onRead);
}

/** Whether a file shows its diff, and the reading of one GitHub gave no patch for. */
function useFileDiff(file: PrFile, openPaths: Set<string>, live: FilesLive | undefined): FileDiff {
  const [open, setOpen] = useState(() => openPaths.has(file.path));
  // The diff stays in its slot, hidden, once it was painted.
  const [painted, setPainted] = useState(open);
  const [, paintAgain] = useReducer((n: number) => n + 1, 0);
  const alive = useRef(true);

  const paintWhenRead = (): void => {
    if (alive.current) flushSync(paintAgain);
  };

  useLayoutEffect(() => {
    alive.current = true;
    if (openPaths.has(file.path) && prNeedsTextDiff(file)) {
      const before = file.textDiff;
      askDiff(file, live, paintWhenRead);
      if (file.textDiff !== before || file.textDiff?.error) paintAgain();
    }
    return () => {
      alive.current = false;
    };
    // Once, when painted: the legacy wiring ran once per paint.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when painted

  const toggle = (): void => {
    const next = !open;
    if (next) openPaths.add(file.path);
    else openPaths.delete(file.path);
    setOpen(next);
    if (!next) return;
    askDiff(file, live, paintWhenRead);
    setPainted(true);
  };
  const retry = (): void => {
    file.textDiff = null;
    askDiff(file, live, paintWhenRead);
    paintAgain();
  };
  return { open, painted, toggle, retry };
}

type FileButtonProps = Readonly<{
  index: number;
  file: PrFile;
  depth: number;
  tree: boolean;
  open: boolean;
  seen: string | null | undefined;
  search: Search | null;
  onClick: (() => void) | undefined;
}>;

/** The classes of a file's line. */
function fileClass({ tree, open, seen, hit }: { tree: boolean; open: boolean; seen: string | null | undefined; hit: boolean }): string {
  return `pr-file${tree ? ' tree' : ''}${open ? ' open' : ''}${seen === 'VIEWED' ? ' is-viewed' : ''}${hit ? ' is-hit' : ''}`;
}

/** The folder a file is in; '' at the root. */
function folderOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash > 0 ? path.slice(0, slash) : '';
}

/** The icon of a file's name, on a page that has file icons. */
function fileIconOf(name: string): string {
  return pageHas.fileIcons ? (maybe(pageDeps.fileIconHtml(name)) ?? '') : '';
}

/** The letter of what happened to a file, in its colour. */
function statusCode(status: string | undefined): ReactElement {
  return <span className={`git-file-code ${status ?? ''}`}>{PR_STATUS_LETTERS[status || ''] || 'M'}</span>;
}

/** After a file's name: its folder (in the list, `where`) and the path it was renamed from. */
function pathOfFile(file: PrFile, where: ReactElement | string): ReactElement {
  return (
    <span className="pr-file-dir">
      {where}
      {file.oldPath ? (
        <>
          {' '}
          <span className="pr-file-from">{`from ${file.oldPath}`}</span>
        </>
      ) : null}
    </span>
  );
}

/** The lines a file gained and lost. */
function fileStats(file: PrFile): ReactElement {
  return (
    <span className="pr-stats mono">
      <span className="pr-add">{`+${file.insertions || 0}`}</span> <span className="pr-del">{`−${file.deletions || 0}`}</span>
    </span>
  );
}

/** A file's line: its status, name, folder (in the list) and changed lines. A click opens its diff. */
function FileButton({ index, file, depth, tree, open, seen, search, onClick }: FileButtonProps): ReactElement {
  const name = pageDeps.pathBasename(file.path) || file.path;
  const dir = folderOf(file.path);
  const fileIcon = fileIconOf(name);
  const title = file.oldPath ? `${file.oldPath} → ${file.path}` : file.path;
  const searching = !!search?.terms.length;
  const mark = (text: string): ReactElement | string => (searching ? <Marked text={text} search={search} /> : text);
  // In the tree the folders say where a file is; the list says it after the name.
  const where = tree ? '' : mark(dir);
  const hit = searching && prFileHit(file.path, search);
  const byPattern = hit && search.terms.some((t) => t.kind === 'glob' && prGlobMatches(t, file.path));
  return (
    <button type="button" className={fileClass({ tree, open, seen, hit })} data-file={index} aria-expanded={open} style={{ '--depth': depth }} title={title} onClick={onClick}>
      <span className="pr-chevron">{icon('chevronRight', 10)}</span>
      {statusCode(file.status)}
      <Icon svg={fileIcon} />
      <span className="pr-file-name mono">{byPattern ? <Marked text={name} search={search} whole /> : mark(name)}</span>
      {pathOfFile(file, where)}
      {fileStats(file)}
    </button>
  );
}

function FileRow({ index, file, depth, tree, openPaths, viewed, search, live }: Readonly<RowProps>): ReactElement {
  const { open, painted, toggle, retry } = useFileDiff(file, openPaths, live);
  // A pull request's files (not a commit's) can be marked as viewed, as on GitHub.
  const seen = viewed ? viewed[file.path] : null;
  const button = <FileButton index={index} file={file} depth={depth} tree={tree} open={open} seen={seen} search={search} onClick={live ? toggle : undefined} />;
  const box = viewed ? (
    <label className={`pr-viewed${seen === 'DISMISSED' ? ' is-dismissed' : ''}`} title={seen === 'DISMISSED' ? 'Changed since you viewed it' : 'Mark as viewed'}>
      <input type="checkbox" data-viewed={index} defaultChecked={seen === 'VIEWED'} onChange={live ? (e) => live.onViewed?.(file, e.target.checked) : undefined} />
      <span>Viewed</span>
    </label>
  ) : null;
  return (
    <>
      {box ? (
        <div className="pr-file-line">
          {button}
          {box}
        </div>
      ) : (
        button
      )}
      <div className="pr-file-diff" data-diff={index} hidden={!open}>
        {painted ? <PrPatch file={file} onRetry={live ? retry : undefined} /> : null}
      </div>
    </>
  );
}

// --- The files ---

type FolderRowProps = Readonly<{
  row: Extract<PrFileRow, { kind: 'folder' }>;
  name: ReactElement | string;
  closedFolders: Set<string>;
  live: FilesLive | undefined;
}>;

/** A folder of the tree: a click closes it, or opens it again. */
function FolderRow({ row, name, closedFolders, live }: FolderRowProps): ReactElement {
  return (
    <button
      type="button"
      className="pr-folder"
      data-folder={row.key}
      aria-expanded={!row.collapsed}
      style={{ '--depth': row.depth }}
      title={row.key}
      onClick={
        live
          ? () => {
              if (closedFolders.has(row.key)) closedFolders.delete(row.key);
              else closedFolders.add(row.key);
              live.repaint();
            }
          : undefined
      }
    >
      <span className="pr-chevron">{icon('chevronRight', 10)}</span>
      <span className="pr-folder-icon">{icon('folder', 12)}</span>
      <span className="pr-folder-name mono">{name}</span>
      <span className="pr-folder-count">{row.count}</span>
    </button>
  );
}

type FilesHeadProps = Readonly<{
  files: PrFile[];
  truncated: FilesEntry['truncated'];
  view: string;
  open: Set<string>;
  closedFolders: Set<string>;
  viewed: Record<string, string> | null;
  live: FilesLive | undefined;
}>;

/** The line over the files: how many changed and by how much, how many are viewed, and their tools. */
function FilesHead({ files, truncated, view, open, closedFolders, viewed, live }: FilesHeadProps): ReactElement {
  const insertions = files.reduce((n, f) => n + (f.insertions || 0), 0);
  const deletions = files.reduce((n, f) => n + (f.deletions || 0), 0);
  const viewedCount = viewed ? files.filter((f) => viewed[f.path] === 'VIEWED').length : 0;
  return (
    <div className="pr-files-head">
      <span>{`${prPlural(files.length, 'file')} changed`}</span>
      <span className="pr-stats mono">
        <span className="pr-add">{`+${insertions}`}</span> <span className="pr-del">{`−${deletions}`}</span>
      </span>
      {truncated ? <span className="pr-files-note">GitHub lists the first 3000 files.</span> : null}
      {viewed ? <span className="pr-viewed-count">{`${viewedCount} of ${files.length} viewed`}</span> : null}
      <FilesTools
        view={view}
        onExpandAll={
          live
            ? () => {
                // Expand all opens every folder and every diff.
                closedFolders.clear();
                for (const file of files) open.add(file.path);
                live.repaint();
              }
            : undefined
        }
        onCollapseAll={
          live
            ? () => {
                // Collapse all closes the diffs and leaves the folders as they are, so the files stay in sight.
                open.clear();
                live.repaint();
              }
            : undefined
        }
        onView={
          live
            ? (next) => {
                if (next === prFileView()) return;
                setPrFileView(next);
                // One choice for every pull request: the other open ones change too.
                live.onView();
              }
            : undefined
        }
      />
    </div>
  );
}

/** How the files are shown: what the view keeps about them. */
type FilesShown = Readonly<{
  view: string;
  open: Set<string>;
  closedFolders: Set<string>;
  viewed: Record<string, string> | null;
  search: Search | null;
  live: FilesLive | undefined;
  stamp: number | string;
}>;

/** The line over the files, then their rows. */
function filesView(entry: FilesEntry, { view, open, closedFolders, viewed, search, live, stamp }: FilesShown): ReactElement {
  const files = entry.files || [];
  if (!files.length) return <div className="pr-files-empty">No files changed.</div>;
  const tree = view === 'tree';
  // The search's words marked in the names, a file a pattern found marked whole.
  const searching = !!search?.terms.length;
  const mark = (text: string): ReactElement | string => (searching ? <Marked text={text} search={search} /> : text);
  const rows = prFileRows(files, view, closedFolders).map((row) => {
    if (row.kind === 'folder') return <FolderRow key={`folder:${row.key}`} row={row} name={mark(row.name)} closedFolders={closedFolders} live={live} />;
    const index = row.file.index;
    // A file starts over at a paint (its diff opens as the view keeps it).
    return <FileRow key={`file:${index}:${stamp}`} index={index} file={present(files[index], 'file of the row')} depth={row.depth} tree={tree} openPaths={open} viewed={viewed} search={search} live={live} />;
  });
  return (
    <>
      <FilesHead files={files} truncated={entry.truncated} view={view} open={open} closedFolders={closedFolders} viewed={viewed} live={live} />
      <div className={`pr-files${tree ? ' is-tree' : ''}`}>{rows}</div>
    </>
  );
}

/**
 * A pull request's changed files, as a tree or a list. Every diff starts
 * closed: a file opens its own, Expand all opens them all.
 */
export function PrFiles({ entry, open = NO_PATHS, view = 'tree', closedFolders = NO_PATHS, viewed = null, search = null, live }: Readonly<FilesProps>): ReactElement {
  const stamp = usePaintStamp();
  if (!entry || entry.loading)
    return (
      <div className="pr-files-empty">
        <span className="git-loading-dot"></span>Reading the changed files…
      </div>
    );
  if (entry.error) {
    return (
      <div className="pr-files-empty is-error">
        <span>{entry.error}</span>
        <button type="button" className="ws-btn ws-btn--sm" data-act="files-retry" onClick={live ? () => live.retry() : undefined}>
          Retry
        </button>
      </div>
    );
  }
  return filesView(entry, { view, open, closedFolders, viewed, search, live, stamp });
}
