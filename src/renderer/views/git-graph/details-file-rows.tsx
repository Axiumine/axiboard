// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of a Git Graph record's files, in the tree and in the flat list, as they are drawn. What a click or a right
// click does comes from details.tsx, as do the page's icons and status letters. A leaf: it imports no module of the view but for types.
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactElement } from 'react';
import { Icon } from '../../ui/Icon';
import type { GgFileChange } from './types';

export interface GgFileListOpts {
  fileViewType?: string;
  compactFolders?: unknown;
  collapsedFolders?: Set<string>;
  codeReview?: { reviewedPaths: Set<string> } | null;
  lastViewedFilePath?: string | null;
  openFilePath?: string | null;
  name?: string;
  depth?: number;
}

export interface GgTreeRow {
  kind: string;
  key: string;
  name: string;
  depth: number;
  count?: number;
  collapsed?: boolean;
  change?: GgFileChange;
}

/** A key per item that stays with the item between draws (its path or folder), made unique when two share one. */
export function uniqueKeys(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const n = seen.get(name) || 0;
    seen.set(name, n + 1);
    return n ? `${name}\n${n}` : name;
  });
}

/** A custom property in an inline style, as `style="--depth:2"`. */
const depthStyle = (depth: number): CSSProperties & Record<'--depth', number> => ({ '--depth': depth });

export function GgFolderRowView({ row, chevron, folderIcon, onFold }: Readonly<{ row: GgTreeRow; chevron: string; folderIcon: string; onFold: () => void }>): ReactElement {
  return (
    <button type="button" className="gg-tree-folder" data-gg-folder-key={row.key} style={depthStyle(row.depth)} onClick={onFold}>
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the chevron is an icon of the app's own tables, asked by a fixed name */}
      <span className="gg-tree-folder-chevron" dangerouslySetInnerHTML={{ __html: chevron }} />
      <Icon svg={folderIcon} />
      <span className="gg-tree-folder-name mono">{row.name}</span>
      {row.count ? <span className="gg-tree-folder-count">{row.count}</span> : null}
    </button>
  );
}

type FileRowProps = Readonly<{
  file: GgFileChange;
  opts: GgFileListOpts;
  /** The file's status, as text, and its A/M/D/R/U letter. */
  status: string;
  glyph: string;
  onOpen: () => void;
  onMenu: (e: ReactMouseEvent<HTMLDivElement>) => void;
}>;

/** `opts.codeReview` (`{key, reviewedPaths: Set}` or null/undefined) drives
 * the "still needs review" bold styling. */
export function GgFileRowView({ file, opts, status, glyph, onOpen, onMenu }: FileRowProps): ReactElement {
  const depth = opts.depth || 0;
  const codeReview = opts.codeReview;
  const reviewed = !!(codeReview && codeReview.reviewedPaths.has(file.path));
  const rowClass = (codeReview && !reviewed ? ' gg-file-unreviewed' : '') + (opts.openFilePath === file.path ? ' gg-file-row-open' : '');
  const eye =
    opts.lastViewedFilePath === file.path ? (
      <span className="gg-file-eye" title="Most recently viewed">
        ◉
      </span>
    ) : null;
  return (
    <div className={`gg-file-row${rowClass}`} data-gg-kind="file" data-gg-file-path={file.path} style={depthStyle(depth)} onClick={onOpen} onContextMenu={onMenu}>
      <span className={`gg-file-status gg-file-status-${status}`}>{glyph}</span>
      <span className="gg-file-name mono">{opts.name || file.path}</span>
      {eye}
      <GgDiffStat file={file} />
    </div>
  );
}

/** The +added / -removed counts of a file (gitGraphDiffStatHtml, as elements). */
function GgDiffStat({ file }: Readonly<{ file: GgFileChange }>): ReactElement | null {
  const parts: ReactElement[] = [];
  if (file.insertions) parts.push(<span key="add" className="gg-diffstat-add">{`+${file.insertions}`}</span>);
  if (file.deletions) parts.push(<span key="del" className="gg-diffstat-del">{`-${file.deletions}`}</span>);
  if (!parts.length) return null;
  return (
    <span className="gg-diffstat">
      {parts.length === 2 ? (
        <>
          {parts[0]} {parts[1]}
        </>
      ) : (
        parts
      )}
    </span>
  );
}
