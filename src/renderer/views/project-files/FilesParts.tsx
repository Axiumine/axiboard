// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab of a project page as React (was project-files-view.js's HTML strings): the
// root tabs, the side panel with its header, the explorer's rows, the Timeline and the diff
// view's shell. files-tab.tsx keeps the state and the window.api calls and mounts these
// with mountIsland; the elements the editors are hosted in (#ws-editor, #ws-editor-side)
// and the containers other roots mount into (#ws-files-list, #ws-search, #ws-timeline) are
// bare here. Icons are SVG strings (PICONS, FICONS) or the <img> of fileIconHtml, drawn as
// their own elements by <Html>.
import { renderToStaticMarkup } from 'react-dom/server';
import type { KeyboardEvent, MouseEvent, ReactElement, ReactNode } from 'react';
import { present } from '../../../common/present';
import { OneRow } from '../../ui/OneRow';
import { Html } from './HtmlNodes';

export interface RootTab {
  path: string;
  label: string;
  icon: string;
  active: boolean;
}

export function RootTabs({ roots, onPick }: Readonly<{ roots: RootTab[]; onPick?: (path: string) => void }>) {
  return (
    <>
      {roots.map((root) => (
        <button key={root.path} type="button" className={`ws-files-root${root.active ? ' active' : ''}`} role="tab" aria-selected={root.active} data-root={root.path} title={root.path} onClick={() => onPick?.(root.path)}>
          <Html html={root.icon} />
          <span>{root.label}</span>
        </button>
      ))}
    </>
  );
}

export interface ViewButton {
  name: string;
  label: string;
  icon: string;
  on: boolean;
}
export interface HeadAction {
  act: string;
  label: string;
  icon: string;
  fold?: boolean;
}

export interface FilesHeadProps {
  viewButtons: ViewButton[];
  title: string;
  root: string;
  actions: HeadAction[];
  /** 'search' puts the "•••" button last, the explorer right after Collapse Folders. */
  search: boolean;
  moreIcon: string;
  /** The Go to File button, beside the views. */
  find: { label: string; icon: string };
  onView?: (view: string) => void;
  /** A header button pressed: its data-act, with the click. */
  onAct?: (act: string, event: MouseEvent<HTMLElement>) => void;
}

export function FilesHead({ viewButtons, title, root, actions, search, moreIcon, find, onView, onAct }: Readonly<FilesHeadProps>) {
  const more = (
    <button type="button" className="ws-ghost ws-files-action ws-files-more" data-act="more" title="More Actions…" aria-label="More Actions" onClick={(event) => onAct?.('more', event)}>
      <Html html={moreIcon} />
    </button>
  );
  return (
    <>
      <span className="ws-files-views" role="tablist" aria-label="Side panel">
        {viewButtons.map((button) => (
          <button key={button.name} type="button" className={`ws-files-view${button.on ? ' on' : ''}`} data-view={button.name} role="tab" aria-selected={button.on} title={button.label} aria-label={button.label} onClick={() => onView?.(button.name)}>
            <Html html={button.icon} />
          </button>
        ))}
      </span>
      <button type="button" className="ws-files-view" data-act="go-to-file" title={find.label} aria-label={find.label} onClick={(event) => onAct?.('go-to-file', event)}>
        <Html html={find.icon} />
      </button>
      <span className="ws-card-title ws-files-title" title={root}>
        {title}
      </span>
      <span className="ws-files-count" aria-live="polite" hidden />
      <span className="ws-files-actions">
        {actions.map((action) => (
          <ActionButton key={action.act} action={action} onAct={onAct}>
            {!search && action.act === 'collapse' ? more : null}
          </ActionButton>
        ))}
        {search ? more : null}
      </span>
    </>
  );
}

function ActionButton({ action, children, onAct }: Readonly<{ action: HeadAction; children: ReactNode; onAct?: FilesHeadProps['onAct'] }>) {
  return (
    <>
      <button type="button" className={`ws-ghost ws-files-action${action.fold ? ' is-foldable' : ''}`} data-act={action.act} title={action.label} aria-label={action.label} onClick={(event) => onAct?.(action.act, event)}>
        <Html html={action.icon} />
      </button>
      {children}
    </>
  );
}

export interface FilesTabViewProps {
  roots: RootTab[];
  onRoot: (path: string) => void;
  view: string;
  root: string;
  isProject: boolean;
  head: FilesHeadProps;
}

const PROJECT_HINT = 'CLAUDE.md is the brief every session reads. The plan and the todos are kept by Axiboard: the Plan and Todos tabs show them. Each attached folder has its own tab above.';

/**
 * The tab: the folders' tabs, the side panel (header, then the explorer's tree and the
 * Timeline, or the Search), the divider and the editor area. The tree, the Timeline and the
 * Search are bare containers other roots mount into; the two editor panes are hosts the
 * viewers and the diff are put in.
 */
export function FilesTabView({ roots, onRoot, view, root, isProject, head }: Readonly<FilesTabViewProps>) {
  return (
    <>
      <OneRow name={`files:${present(roots[0], 'project folder').path}`} className="ws-files-roots" itemClassName="ws-files-root" role="tablist" label="Folders">
        <RootTabs roots={roots} onPick={onRoot} />
      </OneRow>
      <div className="ws-files">
        <div className="ws-files-side" data-view={view}>
          <div className="ws-files-head">
            <FilesHead {...head} />
          </div>
          {view === 'search' ? (
            <div className="ws-search" id="ws-search" data-root={root} />
          ) : (
            <>
              <div className="ws-files-list" id="ws-files-list" role="tree" tabIndex={-1} data-root={root} />
              {isProject ? <div className="ws-help ws-files-hint">{PROJECT_HINT}</div> : null}
              <div className="ws-timeline" id="ws-timeline" data-root={root} hidden />
            </>
          )}
        </div>
        <div className="ws-files-divider" role="separator" aria-label="Resize file tree" aria-orientation="vertical" tabIndex={0} />
        <div className="ws-editor-area">
          <div className="ws-editor" id="ws-editor">
            <div className="ws-editor-empty">Pick a file to read or edit it here.</div>
          </div>
          <div className="ws-editor ws-editor--side" id="ws-editor-side" hidden />
        </div>
      </div>
    </>
  );
}

/** A row of the tree as it is drawn: what is true of it now, and what its events do. */
export interface FileRowView {
  rel: string;
  isDir: boolean;
  /** Neither a folder nor a file: no preview, not opened. */
  binary: boolean;
  selected: boolean;
  cut: boolean;
  picked: boolean;
  /** Whether it was ticked when the tree was drawn (the checkbox's checked attribute). */
  tickedAtDraw: boolean;
  /** The row has a checkbox (selection is on). */
  checkbox: boolean;
  /** aria-selected is set: selection is on, or the ticks were refreshed. */
  ariaSelected: boolean;
  /** aria-expanded: the open state of a folder. */
  expanded: boolean | null;
  paddingLeft: number;
  title: string;
  name: string;
  twistie: string;
  icon: string;
  onClick: (event: MouseEvent<HTMLElement>) => void;
  onContextMenu: (event: MouseEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

export function FileRows({ rows }: Readonly<{ rows: FileRowView[] }>) {
  return (
    <>
      {rows.map((row) => (
        <div
          key={row.rel}
          role="treeitem"
          tabIndex={0}
          data-rel={row.rel}
          title={row.title}
          className={'ws-file-row' + (row.isDir ? ' is-dir' : '') + (row.binary ? ' is-binary' : '') + (row.selected ? ' selected' : '') + (row.cut ? ' is-cut' : '') + (row.picked ? ' is-picked' : '')}
          aria-expanded={row.expanded === null ? undefined : row.expanded}
          aria-selected={row.ariaSelected ? row.picked : undefined}
          style={{ paddingLeft: `${row.paddingLeft}px` }}
          onClick={row.onClick}
          onContextMenu={row.onContextMenu}
          onKeyDown={row.onKeyDown}
        >
          {row.checkbox ? (
            <input
              type="checkbox"
              className="ws-file-check"
              tabIndex={-1}
              aria-label={`Select ${row.name}`}
              defaultChecked={row.tickedAtDraw}
              ref={(box) => {
                if (box) box.checked = row.picked;
              }}
            />
          ) : null}
          <span className="ws-file-twistie">
            <Html html={row.twistie} />
          </span>
          <Html html={row.icon} />
          <span className="ws-file-name">{row.name}</span>
        </div>
      ))}
    </>
  );
}

/** A line of text where the tree or the Timeline has nothing to list. */
export function Note({ className, children }: Readonly<{ className: string; children: ReactNode }>) {
  return <div className={className}>{children}</div>;
}

export interface TimelineRowView {
  key: string;
  working: boolean;
  title: string;
  subject: string;
  meta: string;
  onOpen: () => void;
  onContextMenu: (event: MouseEvent<HTMLElement>) => void;
}

export interface TimelineViewProps {
  rel: string;
  name: string;
  refreshIcon: string;
  closeIcon: string;
  onRefresh: () => void;
  onClose: () => void;
  /** The note shown in place of the list (reading, an error, no repository, no commits), or the rows. */
  note: string | null;
  rows: TimelineRowView[];
}

export function TimelineHead({ rel, name, refreshIcon, closeIcon, onRefresh, onClose }: Readonly<Pick<TimelineViewProps, 'rel' | 'name' | 'refreshIcon' | 'closeIcon' | 'onRefresh' | 'onClose'>>) {
  return (
    <>
      <span className="ws-card-title">Timeline</span>
      <span className="ws-timeline-file" title={rel}>
        {name}
      </span>
      <span className="ws-flex" />
      <button type="button" className="ws-ghost ws-files-action" data-act="refresh" title="Refresh" aria-label="Refresh the Timeline" onClick={() => onRefresh()}>
        <Html html={refreshIcon} />
      </button>
      <button type="button" className="ws-ghost ws-files-action" data-act="close" title="Close" aria-label="Close the Timeline" onClick={() => onClose()}>
        <Html html={closeIcon} />
      </button>
    </>
  );
}

/** The Timeline's header and the commits that changed the file. */
export function TimelineView({ note, rows, ...head }: Readonly<TimelineViewProps>) {
  return (
    <>
      <div className="ws-timeline-head">
        <TimelineHead {...head} />
      </div>
      <div className="ws-timeline-list" role="list">
        {note !== null ? (
          <Note className="ws-timeline-note">{note}</Note>
        ) : (
          rows.map((row) => (
            <div
              key={row.key}
              role="listitem"
              tabIndex={0}
              title={row.title}
              className={'ws-timeline-row' + (row.working ? ' is-working' : '')}
              onClick={() => row.onOpen()}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  row.onOpen();
                }
              }}
              onContextMenu={row.onContextMenu}
            >
              <span className="ws-timeline-dot" />
              <span className="ws-timeline-subject">{row.subject}</span>
              <span className="ws-timeline-meta">{row.meta}</span>
            </div>
          ))
        )}
      </div>
    </>
  );
}

export interface DiffHeadProps {
  icon: string;
  title: string;
  detail: string;
  closeIcon: string;
  onClose?: () => void;
}

export function DiffHead({ icon, title, detail, closeIcon, onClose }: Readonly<DiffHeadProps>) {
  return (
    <>
      <span className="ws-diff-icon">
        <Html html={icon} />
      </span>
      <span className="ws-diff-title">{title}</span>
      {detail ? <span className="ws-diff-detail">{detail}</span> : null}
      <span className="ws-flex" />
      <button type="button" className="ws-ghost ws-files-action ws-diff-close" title="Close" aria-label="Close" onClick={() => onClose?.()}>
        <Html html={closeIcon} />
      </button>
    </>
  );
}

/** The diff view: the bar with its close button over the body the viewer is hosted in (empty, or "No differences."). */
export function DiffShell({ same, ...head }: DiffHeadProps & { same: boolean }) {
  return (
    <>
      <div className="ws-diff-head">
        <DiffHead {...head} />
      </div>
      <div className="ws-diff-body">{same ? <div className="ws-editor-empty">No differences.</div> : null}</div>
    </>
  );
}

/** What the editor area says when it has nothing to show. */
export function EditorMessage({ text }: Readonly<{ text: string }>) {
  return <>{text}</>;
}

// --- Markup of the pieces, for the callers that still ask for the old strings (filesHeadHtml, filesRootTabsHtml) ---

/** A component rendered to a string: only for the published helpers that return markup; the tab itself is drawn live. */
function markup(element: ReactElement): string {
  return renderToStaticMarkup(element);
}

export const rootTabsMarkup = (roots: RootTab[]): string => markup(<RootTabs roots={roots} />);
export const filesHeadMarkup = (props: FilesHeadProps): string => markup(<FilesHead {...props} />);
