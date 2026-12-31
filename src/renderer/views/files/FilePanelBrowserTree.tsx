// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the session file panel's project browser (legacy file-panel.js
// renderProjectBrowser, appendBrowserMessage, appendTreeEntries): the messages
// (no folder, loading, empty, an error) and the folders and files of the
// project, indented by depth. The panel (file-panel.ts) mounts it into
// #project-file-browser-tree each time it draws, under a new `generation` key, so
// every row is a new element, as the legacy tree emptied and rebuilt it.
import { Fragment, useCallback } from 'react';
import type { ReactElement } from 'react';
import type { FileEntry } from '../viewer/file-actions';

/** A message above the tree. */
export interface BrowserMessage {
  text: string;
  kind: 'empty' | 'error' | 'loading';
}

export interface BrowserTreeModel {
  messages: BrowserMessage[];
  /** The entries of the project folder, null while there are none to show. */
  entries: FileEntry[] | null;
  expandedPaths: ReadonlySet<string>;
  directoryCache: ReadonlyMap<string, FileEntry[]>;
  selectedPath: string;
}

export interface BrowserTreeHandlers {
  /** A folder row picked: opened or closed. */
  onToggleFolder(entry: FileEntry, expanded: boolean): void;
  /** A file row picked. */
  onOpenFile(entry: FileEntry): void;
  /** Bind the row's context menu (once per element). */
  bindRow(row: HTMLElement, entry: FileEntry): void;
}

/** The rows already bound, so a React that calls a ref twice (StrictMode) binds one menu. */
const bound = new WeakSet<HTMLElement>();

interface RowProps {
  entry: FileEntry;
  depth: number;
  model: BrowserTreeModel;
  handlers: BrowserTreeHandlers;
}

type RowRef = (row: HTMLButtonElement | null) => void;

/** What an open folder holds, or that it is being read. */
function folderContents({ entry, depth, model, handlers }: Readonly<RowProps>): ReactElement {
  const children = model.directoryCache.get(entry.relativePath);
  if (children) return <Entries entries={children} depth={depth + 1} model={model} handlers={handlers} />;
  return (
    <div className="project-file-tree-loading" style={{ paddingLeft: `${12 + (depth + 1) * 14}px` }}>
      Loading…
    </div>
  );
}

/** A folder's row and, when it is open, what it holds under it. */
function directoryRow(props: Readonly<RowProps>, ref: RowRef, paddingLeft: string): ReactElement {
  const { entry, model, handlers } = props;
  const expanded = model.expandedPaths.has(entry.relativePath);
  return (
    <>
      <button ref={ref} className="project-file-tree-row directory" style={{ paddingLeft }} data-path={entry.relativePath} aria-expanded={expanded ? 'true' : 'false'} onClick={() => handlers.onToggleFolder(entry, expanded)}>
        <span className="project-file-tree-chevron">{expanded ? '⌄' : '›'}</span>
        <span className="project-file-tree-icon">{expanded ? '📂' : '📁'}</span>
        <span className="project-file-tree-name">{entry.name}</span>
      </button>
      {expanded && folderContents(props)}
    </>
  );
}

/** What a file's row says under the pointer. */
function fileTitle(entry: FileEntry): string {
  if (entry.viewable) return entry.relativePath;
  return entry.type === 'file' ? `${entry.relativePath}\nOpen in default application` : 'This item cannot be opened';
}

/** The row of a file, or of what is neither a file nor a folder (it takes no click). */
function fileRow({ entry, model, handlers }: Readonly<RowProps>, ref: RowRef, paddingLeft: string): ReactElement {
  const isFile = entry.type === 'file';
  const className = ['project-file-tree-row', 'file', model.selectedPath === entry.relativePath ? 'selected' : '', isFile ? '' : 'preview-unavailable'].filter(Boolean).join(' ');
  return (
    <button ref={ref} className={className} style={{ paddingLeft }} data-path={entry.relativePath} title={fileTitle(entry)} onClick={isFile ? () => handlers.onOpenFile(entry) : undefined}>
      <span className="project-file-tree-spacer" />
      <span className="project-file-tree-icon">📄</span>
      <span className="project-file-tree-name">{entry.name}</span>
    </button>
  );
}

function Row(props: Readonly<RowProps>): ReactElement {
  const { entry, depth, handlers } = props;
  const ref = useCallback(
    (row: HTMLButtonElement | null) => {
      if (!row || bound.has(row)) return;
      bound.add(row);
      handlers.bindRow(row, entry);
    },
    [handlers, entry],
  );
  const paddingLeft = `${8 + depth * 14}px`;
  return entry.type === 'directory' ? directoryRow(props, ref, paddingLeft) : fileRow(props, ref, paddingLeft);
}

function Entries({ entries, depth, model, handlers }: Readonly<{ entries: FileEntry[]; depth: number; model: BrowserTreeModel; handlers: BrowserTreeHandlers }>): ReactElement {
  return (
    <>
      {entries.map((entry) => (
        <Row key={entry.relativePath} entry={entry} depth={depth} model={model} handlers={handlers} />
      ))}
    </>
  );
}

export function FilePanelBrowserTree({ model, handlers }: Readonly<{ model: BrowserTreeModel; handlers: BrowserTreeHandlers }>): ReactElement {
  return (
    <Fragment>
      {model.messages.map((message) => (
        <div key={message.kind} className={`project-file-browser-message ${message.kind}`}>
          {message.text}
        </div>
      ))}
      {model.entries && <Entries entries={model.entries} depth={0} model={model} handlers={handlers} />}
    </Fragment>
  );
}
