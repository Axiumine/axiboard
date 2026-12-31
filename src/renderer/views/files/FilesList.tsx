// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's Files tab list (legacy files-view.js buildMemoryGroup,
// buildFileItem, drawFilesSelection): the sections as groups of rows, the
// selection bar over them, or the empty message. files-view.tsx decides what
// is shown (files-list.ts) and mounts this into #memory-content each time it
// draws or the selection, the marked file or a group's fold changes, with
// mountIsland(..., { sync: true }).
//
// The classes are the legacy ones: the stylesheet and the other scripts
// (`.memory-item`, `.active`, `.is-selected`, `.collapsed`) read them. A row
// shows `active` (its file is the one in the editor), `is-selected`, and, while
// a pinned one is dragged, `is-dragging` and `drop-before` / `drop-after`.
import { useSyncExternalStore } from 'react';
import type { DragEvent, MouseEvent, ReactElement } from 'react';
import { pinnedDropIndex } from './files-list';
import type { FileEntry } from './files-list';
import { nodeOf } from '../../ui/event-target';
import { maybe } from '../../../common/maybe';

/** What a row knows of the pinned ones of its group: the drag type that tells them apart, and their paths. */
export interface Pins {
  type: string;
  paths: string[];
}

/** What kind of row a file is in the list. */
export interface RowKind {
  agent: boolean;
  opened: boolean;
  pinned: boolean;
  listed?: boolean;
  pins?: Pins | null;
}

/** A project's group in the list, which can be pinned. */
export interface ProjectGroup {
  key: string;
  pinned: boolean;
  shownPinned: string[];
}

/** One row of a group. */
export interface RowModel {
  file: FileEntry;
  kind: RowKind;
  /** The text of the meta line when it is not the file's date or "File not found". */
  meta?: string;
}

/** One section of the list. */
export interface GroupModel {
  key: string;
  label: string;
  className: string;
  project: ProjectGroup | null;
  rows: RowModel[];
}

/** What the list shows: its groups, or the message that says why there are none. */
export interface FilesListView {
  empty: string | null;
  groups: GroupModel[];
}

/** How a pinned row, or a pinned project's group, is moved by dragging. */
export interface PinnedDrag {
  type: string;
  ids: () => string[];
  move: (id: string, index: number | null) => unknown;
}

/** The page's helpers the rows draw with (read when drawn, the page's globals are not there at load). */
export interface FilesListHelpers {
  starIconSvg(on: boolean, size: number): string;
  fileIconHtml(name: string): string;
  scheduleIcon(size: number): string;
  closeIcon(size: number): string;
  formatDate(date: Date): string;
}

export interface FilesListActions {
  /** A row clicked. */
  clickRow(row: RowModel, groupKey: string, event: MouseEvent<HTMLElement>): void;
  /** A row's context menu. */
  contextRow(row: RowModel, event: MouseEvent<HTMLElement>): void;
  toggleFilePinned(filePath: string, pinned: boolean): void;
  closeListed(filePath: string): void;
  removeFromList(filePath: string): void;
  toggleProjectPinned(key: string, pinned: boolean): void;
  contextProject(project: ProjectGroup, position: { x: number; y: number }): void;
  toggleGroup(key: string): void;
  /** The drag of a pinned file's row; of a pinned project's group. */
  fileDrag(pins: Pins): PinnedDrag;
  projectDrag(): PinnedDrag;
  openSelected(): void;
  clearSelection(): void;
}

export interface FilesListProps {
  view: FilesListView;
  selection: ReadonlySet<string>;
  /** The file in the editor, whose rows are marked. */
  active: string | null;
  collapsed: ReadonlyMap<string, boolean>;
  helpers: FilesListHelpers;
  actions: FilesListActions;
}

// --- The marks of a drag ---
// Which element is being dragged and which one the pointer is over: a tiny
// store, so only the two rows concerned draw again.

interface DragMarks {
  dragging: string | null;
  drop: { id: string; after: boolean } | null;
}

let marks: DragMarks = { dragging: null, drop: null };
const markListeners = new Set<() => void>();

function setMarks(next: DragMarks): void {
  marks = next;
  for (const listener of [...markListeners]) listener();
}

function subscribeMarks(listener: () => void): () => void {
  markListeners.add(listener);
  return () => {
    markListeners.delete(listener);
  };
}

/** 'a' while a drop would land after `id`, 'b' while before it. */
function dropMark(id: string): string {
  if (marks.drop?.id !== id) return '';
  return marks.drop.after ? 'a' : 'b';
}

/** 'd' while dragged, 'a' / 'b' while a drop would land after / before it. */
function useMarks(id: string): string {
  return useSyncExternalStore(subscribeMarks, () => (marks.dragging === id ? 'd' : '') + dropMark(id));
}

const classes = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(' ');

function markClasses(state: string): (string | false)[] {
  return [state.includes('d') && 'is-dragging', state.includes('b') && 'drop-before', state.includes('a') && 'drop-after'];
}

interface DragProps {
  itemProps: {
    onDragOver: (e: DragEvent<HTMLElement>) => void;
    onDragLeave: (e: DragEvent<HTMLElement>) => void;
    onDrop: (e: DragEvent<HTMLElement>) => void;
  };
  handleProps: {
    draggable: true;
    onDragStart: (e: DragEvent<HTMLElement>) => void;
    onDragEnd: () => void;
  };
}

/**
 * A pinned row, or a pinned project's group (dragged by its header), moved by
 * dragging it onto another of its kind: the handlers for the element that is
 * dragged (`handleProps`) and for the ones it can be dropped on (`itemProps`).
 */
function pinnedDrag(markId: string, id: string, { type, ids, move }: PinnedDrag): DragProps {
  // A drag event made by hand may carry no data.
  const accepts = (e: DragEvent<HTMLElement>): boolean => Array.from(maybe(e.dataTransfer)?.types || []).includes(type);
  const lowerHalf = (e: DragEvent<HTMLElement>): boolean => {
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientY > rect.top + rect.height / 2;
  };
  return {
    handleProps: {
      draggable: true,
      onDragStart: (e) => {
        e.dataTransfer.setData(type, id);
        e.dataTransfer.effectAllowed = 'move';
        setMarks({ ...marks, dragging: markId });
      },
      onDragEnd: () => setMarks({ dragging: null, drop: null }),
    },
    itemProps: {
      onDragOver: (e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const after = lowerHalf(e);
        if (marks.drop?.id !== markId || marks.drop.after !== after) setMarks({ ...marks, drop: { id: markId, after } });
      },
      onDragLeave: (e) => {
        if (!e.currentTarget.contains(nodeOf(e.relatedTarget)) && marks.drop?.id === markId) setMarks({ ...marks, drop: null });
      },
      onDrop: (e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.stopPropagation();
        const from = e.dataTransfer.getData(type);
        const after = lowerHalf(e);
        setMarks({ ...marks, drop: null });
        const index = pinnedDropIndex(ids(), from, id, after);
        if (index !== null) move(from, index);
      },
    },
  };
}

// --- The rows ---

const BRAIN_ICON =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4"/><path d="M17.599 6.5a3 3 0 0 0 .399-1.375"/><path d="M6.003 5.125A3 3 0 0 0 6.401 6.5"/><path d="M3.477 10.896a4 4 0 0 1 .585-.396"/><path d="M19.938 10.5a4 4 0 0 1 .585.396"/><path d="M6 18a4 4 0 0 1-1.967-.516"/><path d="M19.967 17.484A4 4 0 0 1 18 18"/></svg>';

interface RowButtonProps {
  className: string;
  title: string;
  html: string;
  pressed?: boolean;
  onPress: () => unknown;
}

function RowButton({ className, title, html, pressed, onPress }: Readonly<RowButtonProps>): ReactElement {
  return (
    <button
      type="button"
      className={`session-move-btn ${className}`}
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      onClick={(e) => {
        e.stopPropagation();
        onPress();
      }}
      // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the button's icon is the app's own SVG: the star or the close cross
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

interface RowProps {
  row: RowModel;
  groupKey: string;
  index: number;
  selected: boolean;
  active: boolean;
  helpers: FilesListHelpers;
  actions: FilesListActions;
}

function FileIcon({ file, agent, helpers }: Readonly<{ file: FileEntry; agent: boolean; helpers: FilesListHelpers }>): ReactElement {
  // Agent files keep their icons: a clock for schedule-*.md, a brain for the rest.
  if (agent) {
    const isSchedule = !!file.filename?.startsWith('schedule-');
    // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG: a schedule's or an agent's
    return <span className={isSchedule ? 'memory-schedule-icon' : 'memory-brain-icon'} dangerouslySetInnerHTML={{ __html: isSchedule ? helpers.scheduleIcon(15) : BRAIN_ICON }} />;
  }
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG, chosen by the file's name, which is not in it
  return <span className="memory-file-icon" dangerouslySetInnerHTML={{ __html: helpers.fileIconHtml(String(file.filename)) }} />;
}

/** A row's meta line: why the file is not there, else its date. */
function metaText(file: FileEntry, helpers: FilesListHelpers): string {
  if (file.unreachable) return 'Cannot be reached now';
  if (file.exists === false) return 'File not found';
  return file.modified ? helpers.formatDate(new Date(file.modified)) : '';
}

/** A row's text: its name, after its project's when it says one, its path and its meta line. */
function RowText({ file, meta }: Readonly<{ file: FileEntry; meta: string }>): ReactElement {
  return (
    <div className="session-info">
      <div className="session-summary">
        {file.projectName ? (
          <>
            <span className="files-row-project" title={file.projectName}>
              {file.projectName}
            </span>
            <span className="files-row-project-separator"> · </span>
            {file.filename}
          </>
        ) : (
          file.filename
        )}
      </div>
      <div className="session-id" title={file.filePath}>
        {file.displayPath || ''}
      </div>
      <div className="session-meta">{meta}</div>
    </div>
  );
}

/** A row's buttons: its pin, and what takes it off the list. */
function rowButtons({ file, kind }: RowModel, helpers: FilesListHelpers, actions: FilesListActions): ReactElement {
  const { opened, pinned, listed = false } = kind;
  return (
    <div className="session-actions">
      <RowButton className={`files-pin-btn${pinned ? ' on' : ''}`} title={pinned ? 'Unpin' : 'Pin to the top'} html={helpers.starIconSvg(pinned, 14)} pressed={pinned} onPress={() => actions.toggleFilePinned(file.filePath, !pinned)} />
      {listed ? <RowButton className="files-remove-btn" title="Close" html={helpers.closeIcon(14)} onPress={() => actions.closeListed(file.filePath)} /> : opened && <RowButton className="files-remove-btn" title="Remove from list" html={helpers.closeIcon(14)} onPress={() => actions.removeFromList(file.filePath)} />}
    </div>
  );
}

/** A row of the tab, as the agent files' rows have always looked. */
function Row({ row, groupKey, index, selected, active, helpers, actions }: Readonly<RowProps>): ReactElement {
  const { file, kind } = row;
  const { agent, pinned, pins = null } = kind;
  const drag = pinned && pins ? pinnedDrag(`${groupKey}\t${index}`, file.filePath, actions.fileDrag(pins)) : null;
  const dragState = useMarks(`${groupKey}\t${index}`);
  const className = classes('session-item', 'memory-item', pinned && 'is-pinned', file.exists === false && 'is-missing', selected && 'is-selected', active && 'active', ...markClasses(dragState));
  const meta = row.meta ?? metaText(file, helpers);
  // A pinned row is dragged, and is dropped on.
  const dragged = drag ? { ...drag.handleProps, ...drag.itemProps } : {};
  return (
    <div
      className={className}
      data-filepath={file.filePath}
      {...dragged}
      onClick={(e) => actions.clickRow(row, groupKey, e)}
      onContextMenu={(e) => {
        e.preventDefault();
        actions.contextRow(row, e);
      }}
    >
      <div className="session-row">
        <FileIcon file={file} agent={agent} helpers={helpers} />
        <RowText file={file} meta={meta} />
        {rowButtons(row, helpers, actions)}
      </div>
    </div>
  );
}

// --- The groups ---

interface GroupProps {
  group: GroupModel;
  collapsed: boolean;
  selection: ReadonlySet<string>;
  active: string | null;
  helpers: FilesListHelpers;
  actions: FilesListActions;
}

/** A group's header: a click folds it; a project's has its pin, its menu and, when pinned, is dragged. */
function groupHeader({ group, drag, helpers, actions }: Readonly<Pick<GroupProps, 'group' | 'helpers' | 'actions'> & { drag: DragProps | null }>): ReactElement {
  const { project } = group;
  return (
    <div
      className="project-header"
      {...drag?.handleProps}
      onContextMenu={
        project
          ? (e) => {
              e.preventDefault();
              actions.contextProject(project, { x: e.clientX, y: e.clientY });
            }
          : undefined
      }
      onClick={() => actions.toggleGroup(group.key)}
    >
      <span className="arrow">{'▼'}</span>
      <span className="project-name">{group.label}</span>
      {project && (
        <RowButton className={`files-pin-btn files-project-pin${project.pinned ? ' on' : ''}`} title={project.pinned ? 'Unpin project' : 'Pin project to the top'} html={helpers.starIconSvg(project.pinned, 13)} pressed={project.pinned} onPress={() => actions.toggleProjectPinned(project.key, !project.pinned)} />
      )}
      <span className="memory-file-count">{String(group.rows.length)}</span>
    </div>
  );
}

/** A section of the tab. A project's group can be pinned. */
function Group({ group, collapsed, selection, active, helpers, actions }: Readonly<GroupProps>): ReactElement {
  const { project } = group;
  const markId = `group\t${group.key}`;
  const drag = project?.pinned ? pinnedDrag(markId, project.key, actions.projectDrag()) : null;
  const dragState = useMarks(markId);
  const className = classes('project-group', group.className, project?.pinned && 'files-pinned-project', collapsed && 'collapsed', ...markClasses(drag ? dragState : ''));
  return (
    <div className={className} {...drag?.itemProps}>
      {groupHeader({ group, drag, helpers, actions })}
      <div className="project-sessions">
        {group.rows.map((row, index) => (
          <Row key={`${index}\t${row.file.filePath}`} row={row} groupKey={group.key} index={index} selected={selection.has(row.file.filePath)} active={active === row.file.filePath} helpers={helpers} actions={actions} />
        ))}
      </div>
    </div>
  );
}

/** The bar over the list that opens the selected rows. */
function SelectionBar({ count, actions }: Readonly<{ count: number; actions: FilesListActions }>): ReactElement {
  return (
    <div className="files-selection-bar">
      <span>{`${count} selected`}</span>
      <button type="button" className="files-selection-open" onClick={() => actions.openSelected()}>
        Open
      </button>
      <button type="button" className="files-selection-clear" onClick={() => actions.clearSelection()}>
        Clear
      </button>
    </div>
  );
}

export function FilesList({ view, selection, active, collapsed, helpers, actions }: Readonly<FilesListProps>): ReactElement {
  if (view.empty !== null) return <div className="plans-empty">{view.empty}</div>;
  return (
    <>
      {selection.size > 0 && <SelectionBar count={selection.size} actions={actions} />}
      {view.groups.map((group) => (
        <Group key={group.key} group={group} collapsed={collapsed.get(group.key) === true} selection={selection} active={active} helpers={helpers} actions={actions} />
      ))}
    </>
  );
}
