// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Changed files and their diffs, of a pull request or of one of its commits. A tree of folders at first, or GitHub's
// list (`t`), as on the phone. Every diff starts closed: enter opens one, or closes and opens a folder; space marks a
// file of the pull request as viewed.
import { useState, type ReactNode } from 'react';
import type { TreeRow } from '@axiboard/shared/git-tree';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { DEFAULT_FILE_VIEW, fileRows, type FileView } from '@axiboard/shared/pulls-detail-model';
import { needsTextDiff, noPatchText, fileLetter } from '@axiboard/shared/pulls-list-model';
import type { FileDiffAnswer, PullRequestFile } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { DiffView, List, Message, plainText, State, type ListRow, type Tone } from '../../ui/kit';
import { createStore, useStore } from '../../ui/store';
import { withRemote } from '../forges/repo';
import { answered, plural } from '../forges/text';

/** Where a file's text is read from when GitHub gave no patch: the pull request, or one of its commits. */
export type DiffOf = { readonly number: number } | { readonly sha: string };

const gitDiff = (file: PullRequestFile, patch: string): string => `--- a/${file.oldPath ?? file.path}\n+++ b/${file.path}\n${patch}`;

/** The diff of a file GitHub gave no patch for. */
export async function readFileDiff(link: Link, repo: RepoRef, of: DiffOf, file: PullRequestFile) {
  const asked = withRemote(repo, { ...of, path: file.path, oldPath: file.oldPath, status: file.status });
  return answered(await link.request('get-pull-request-file-diff', repo.projectId, repo.folder, asked), 'The file could not be read.');
}

interface OneFileProps {
  readonly file: PullRequestFile;
  readonly repo: RepoRef;
  readonly of: DiffOf;
  readonly focused: boolean;
  /** `f` and `shift+f` go to the next and previous file of the list. */
  readonly onFile?: ((direction: 1 | -1) => void) | undefined;
}

function Read({ file, repo, of, focused, onFile }: OneFileProps): ReactNode {
  const read = useLoaded<FileDiffAnswer>(`diff ${file.path}`, (link) => readFileDiff(link, repo, of, file));
  return <State of={read}>{(answer) => (answer.patch ? <DiffView diff={gitDiff(file, answer.patch)} path={file.path} focused={focused} onFile={onFile} /> : <Message text={noPatchText(file, answer)} />)}</State>;
}

/** One file's diff. */
export function FileDiff(props: Readonly<OneFileProps>): ReactNode {
  const { file, focused, onFile } = props;
  const { link } = useShell();
  if (file.patch) return <DiffView diff={gitDiff(file, file.patch)} path={file.path} focused={focused} onFile={onFile} />;
  if (needsTextDiff(file) && link.has('get-pull-request-file-diff')) return <Read {...props} />;
  return <Message text={noPatchText(file)} />;
}

export interface FilesProps {
  readonly files: readonly PullRequestFile[];
  readonly focused: boolean;
  readonly onOpen: (file: PullRequestFile) => void;
  /** The files marked as viewed, of a pull request; space turns one on or off. */
  readonly viewed?: Readonly<Record<string, 'VIEWED' | 'DISMISSED'>> | undefined;
  readonly onViewed?: ((file: PullRequestFile, viewed: boolean) => void) | undefined;
  /** GitHub gave only part of the files. */
  readonly truncated?: boolean | undefined;
  /** `a` opens every diff on one page. */
  readonly onAll?: (() => void) | undefined;
  /** The files a search of the list found. */
  readonly hits?: ((path: string) => boolean) | undefined;
}

const VIEWED = { VIEWED: 'viewed', DISMISSED: 'viewed, changed since' };

const TONES: Record<PullRequestFile['status'], Tone> = { added: 'ok', deleted: 'danger', modified: 'warning', renamed: 'warning' };

type Row = TreeRow<PullRequestFile>;

const keyOf = (row: Row): string => `${row.kind} ${row.key}`;

/** What the filter reads: the whole path, whatever the row shows of it. */
const textOf = (row: Row): string => (row.kind === 'folder' ? row.key : row.item.path);

/** The name a file goes by: its own under its folders, else its whole path; a rename says from where. */
function nameOf({ name, item }: Extract<Row, { kind: 'file' }>, view: FileView): string {
  const shown = view === 'tree' ? name : item.path;
  return item.oldPath && item.oldPath !== item.path ? `${item.oldPath} → ${shown}` : shown;
}

function rowOf(row: Row, view: FileView, { viewed, hits }: Pick<FilesProps, 'viewed' | 'hits'>): ListRow {
  const indent = row.depth * 2;
  if (row.kind === 'folder') return { mark: row.collapsed ? '▸' : '▾', title: plainText(row.name), detail: plural(row.count, 'file'), indent };
  const { item } = row;
  const state = viewed?.[item.path];
  const found = hits?.(item.path) ? '» found by the search' : '';
  return { mark: fileLetter(item), tone: TONES[item.status], title: plainText(nameOf(row, view)), detail: [`+${item.insertions} -${item.deletions}`, state ? VIEWED[state] : '', found].filter(Boolean).join(' · '), indent };
}

/** "3 files · +10 -2 · 1/3 viewed" */
function summaryOf(files: readonly PullRequestFile[], viewed: FilesProps['viewed']): string {
  const insertions = files.reduce((all, file) => all + file.insertions, 0);
  const deletions = files.reduce((all, file) => all + file.deletions, 0);
  const seen = viewed ? `${files.filter((file) => viewed[file.path] === 'VIEWED').length}/${files.length} viewed` : '';
  return [plural(files.length, 'file'), `+${insertions} -${deletions}`, seen].filter(Boolean).join(' · ');
}

/** The layout chosen, kept while the program runs, as the phone keeps it. */
const layout = createStore<FileView>(DEFAULT_FILE_VIEW);

/** The rows of the files as the layout draws them, and which folders are closed. */
function useRows(files: readonly PullRequestFile[]) {
  const view = useStore(layout);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set<string>());
  const rows = fileRows(files, view, closed);
  const toggle = (folder: string): void => {
    setClosed((was) => {
      const next = new Set(was);
      if (!next.delete(folder)) next.add(folder);
      return next;
    });
  };
  const expandAll = (): void => setClosed(new Set<string>());
  // Every folder, those inside a closed one too.
  const collapseAll = (): void => {
    const everything = fileRows(files, 'tree');
    setClosed(new Set(everything.filter((row) => row.kind === 'folder').map((row) => row.key)));
  };
  const turn = (): void => layout.set((was) => (was === 'tree' ? 'list' : 'tree'));
  return { view, rows, toggle, expandAll, collapseAll, turn };
}

function useFileKeys({ focused, viewed = {}, onViewed, onAll }: FilesProps, tree: ReturnType<typeof useRows>, row: Row | undefined): void {
  const file = row?.kind === 'file' ? row.item : null;
  useKeys(focused, [
    ...(onAll ? [{ key: 'a', label: 'all differences', run: onAll }] : []),
    ...(onViewed && file ? [{ key: 'space', label: 'viewed', run: () => onViewed(file, viewed[file.path] !== 'VIEWED') }] : []),
    { key: 't', label: tree.view === 'tree' ? 'as list' : 'as tree', run: tree.turn },
    ...(tree.view === 'tree'
      ? [
          { key: 'e', label: 'expand all', run: tree.expandAll },
          { key: 'c', label: 'collapse all', run: tree.collapseAll },
        ]
      : []),
  ]);
}

export function Files(props: FilesProps): ReactNode {
  const { files, focused, onOpen, viewed, truncated } = props;
  const tree = useRows(files);
  const [selected, setSelected] = useState<string>();
  useFileKeys(props, tree, tree.rows.find((row) => keyOf(row) === selected) ?? tree.rows[0]);
  const open = (row: Row): void => {
    if (row.kind === 'folder') tree.toggle(row.key);
    else onOpen(row.item);
  };
  return (
    <>
      <Message text={summaryOf(files, viewed)} />
      {truncated ? <Message text="GitHub lists the first 3000 files." tone="warning" /> : null}
      <List items={tree.rows} keyOf={keyOf} textOf={textOf} row={(row) => rowOf(row, tree.view, props)} focused={focused} onSelect={(row) => setSelected(keyOf(row))} onOpen={open} filterable empty="No files changed." />
    </>
  );
}
