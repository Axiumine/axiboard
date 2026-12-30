// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The table of the Compare (git-graph-compare.js gitGraphCompareTableHtml): one
// row per file (under its folders, in the tree), one column per step, drawn by
// compare.ts as a live React root. What the page draws itself (the folder's
// icons, the lines added and removed of a file) comes in as the page's HTML
// and is parsed to elements by Icon; every name and path is React text.
import { Fragment } from 'react';
import type { CSSProperties } from 'react';
import { Icon } from '../../../ui/Icon';
import { pageDeps } from '../page-deps';
import type { CompareFile } from './compare';

/** One of the page's icons (gitGraphIcon), as HTML. */
export function gitGraphCompareIcon(name: string, size: number): string {
  return pageDeps.gitGraphIcon(name, size);
}

/** A file's status in one step: its glyph, then the lines added and removed. */
export function CompareStatus({ file }: Readonly<{ file: CompareFile }>) {
  const glyph = pageDeps.gitGraphFileStatusGlyph(file.status);
  const stat = pageDeps.gitGraphDiffStatHtml(file);
  return (
    <>
      <span className={`gg-file-status gg-file-status-${file.status || 'modified'}`}>{glyph}</span>
      <Icon svg={stat} />
    </>
  );
}

interface TableRowBase {
  /** The row's key in the table: the folder's, or the file's path. */
  key: string;
  depth: number;
  name: string;
}

interface FolderTableRow extends TableRowBase {
  kind: 'folder';
  /** How many files it holds, and whether it is folded (the chevron). */
  count?: number;
  collapsed?: boolean;
  /** The cell spans the file column and every step. */
  colSpan?: number;
}

interface FileTableRow extends TableRowBase {
  kind: 'file';
  /** The path, the tooltip, and the name as shown (list view: the folder dimmed). */
  path: string;
  title?: string;
  dir?: string;
  base?: string;
  selected?: boolean;
  list?: boolean;
  /** Each step's file (null: unchanged there). */
  cells?: (CompareFile | null)[];
}

export type TableRow = FolderTableRow | FileTableRow;

export interface TableStep {
  title: string;
  label: string;
}

const depthStyle = (depth: number): CSSProperties & Record<'--depth', number> => ({ '--depth': depth });

/** A folder's row, with its chevron, its icon and how many files it holds. */
function CompareFolderRow({ row, onFolder }: Readonly<{ row: FolderTableRow; onFolder: ((key: string) => void) | undefined }>) {
  return (
    <tr className="gg-cmp-folder" data-folder-key={row.key} onClick={onFolder ? () => onFolder(row.key) : undefined}>
      <td className="gg-cmp-file gg-cmp-indent" colSpan={row.colSpan} style={depthStyle(row.depth)}>
        <span className="gg-tree-folder-chevron">
          <Icon svg={gitGraphCompareIcon(row.collapsed ? 'chevronRight' : 'chevronDown', 11)} />
        </span>
        <Icon svg={gitGraphCompareIcon('folder', 12)} /> <span className="mono">{row.name}</span> <span className="gg-tree-folder-count">{row.count || ''}</span>
      </td>
    </tr>
  );
}

/** A file's row: its name, then one cell per step. */
function CompareFileRow({ row, onRow }: Readonly<{ row: FileTableRow; onRow: ((path: string) => void) | undefined }>) {
  const name = row.list ? (
    <>
      <span className="gg-cmp-dir">{row.dir}</span>
      {row.base}
    </>
  ) : (
    row.name
  );
  return (
    <tr className={`gg-cmp-row${row.selected ? ' gg-cmp-row-selected' : ''}`} data-path={row.path} onClick={onRow ? () => onRow(row.path) : undefined}>
      <td className={`gg-cmp-file mono${row.list ? '' : ' gg-cmp-indent gg-cmp-indent-file'}`} title={row.title} style={depthStyle(row.depth)}>
        {name}
      </td>
      {(row.cells ?? []).map((cell, step) =>
        cell === null ? (
          <td key={step} className="gg-cmp-cell gg-cmp-cell-none" data-step={step} title="No change in this step">
            ·
          </td>
        ) : (
          <td key={step} className="gg-cmp-cell" data-step={step}>
            <CompareStatus file={cell} />
          </td>
        ),
      )}
    </tr>
  );
}

/** onFolder: a folder row was pressed (its key); onRow: a file row was pressed (its path). Without them (static markup) rows do nothing. */
export function CompareTable({ steps, rows, onFolder, onRow }: Readonly<{ steps: readonly TableStep[]; rows: readonly TableRow[]; onFolder?: (key: string) => void; onRow?: (path: string) => void }>) {
  return (
    <table className="gg-cmp-table">
      <thead>
        <tr>
          <th className="gg-cmp-file-head">File</th>
          {steps.map((step, i) => (
            <th key={i} className="gg-cmp-step mono" title={step.title}>
              {step.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{rows.map((row) => (row.kind === 'folder' ? <CompareFolderRow key={row.key} row={row} onFolder={onFolder} /> : <CompareFileRow key={row.key} row={row} onRow={onRow} />))}</tbody>
    </table>
  );
}

export interface TitleCommit {
  name: string;
  subject: string;
}

/** The title of the comparison: each commit's name and title, oldest first, with an arrow between. */
export function CompareTitle({ commits }: Readonly<{ commits: readonly TitleCommit[] }>) {
  return (
    <>
      {commits.map((commit, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="gg-cmp-arrow">→</span>}
          <span className="gg-cmp-commit">
            <span className="mono">{commit.name}</span>
            {commit.subject ? (
              <>
                {' '}
                <span className="gg-cmp-subject" title={commit.subject}>
                  {commit.subject}
                </span>
              </>
            ) : null}
          </span>
        </Fragment>
      ))}
    </>
  );
}
