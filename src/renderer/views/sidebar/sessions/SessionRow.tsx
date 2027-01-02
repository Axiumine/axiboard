// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's row of the Sessions tab (legacy sidebar.js: buildSessionItem and the handlers
// bindSessionListEvents gave it), as React. The row is drawn from the data of the last render
// (`SessionRowData`); a row whose rename is open stays as it was until the next render.
import { useCallback } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactElement } from 'react';
import { AwaitingMark } from '../../../ui/AwaitingMark';
import { ContextMeter } from '../../../ui/ContextMeter';
import { SessionAgentMark } from '../../agent-profiles/session-agent';
import { FileConflictMark } from '../../checks/FileConflictMark';
import { ICONS } from '../../../ui/icons';
import { LaterMark } from '../../../ui/LaterMark';
import { PullRequestMark } from '../../../ui/PullRequestMark';
import { SendBackButton } from '../../unattended/SendBack';
import { QuietMark } from '../../../ui/QuietMark';
import { SessionStateMark } from '../../../ui/SessionStateMark';
import { htmlNodes } from '../../projects/html-nodes';
import type { SidebarSession } from '../types';
import { folderOfSession, stopOrDismiss, toggleArchive, toggleSessionStar } from './actions';
import { env } from './env';
import { sessionMoreMenuItems } from './menu';
import type { SessionRowData } from './model';
import type { RenameEntry, SidebarUi } from './ui-state';
import { useEnforcedClass } from './enforce';
import { usePainter } from '../../../theme/react';

const CLOSE_X = '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l6 6M9 3l-6 6"/></svg>';
const DISMISS_X = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l6 6M9 3l-6 6"/></svg>';
const STOP_SQUARE = '<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="2" width="8" height="8" rx="1"/></svg>';
const FORK =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5"/><path d="M8 3h-5v5"/><path d="M21 3l-7.536 7.536a5 5 0 0 0-1.464 3.534v6.93"/><path d="M3 3l7.536 7.536a5 5 0 0 1 1.464 3.534v.93"/></svg>';
const MORE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

interface RowProps {
  row: SessionRowData;
  /** sessionMap's record of the session when the list was drawn: with none, the row has no handlers. */
  bound: SidebarSession | undefined;
  ui: SidebarUi;
  /** The number of the render that made `row`. */
  generation: number;
}

/** The input a rename opens in place of the summary. */
function RenameInput({ sessionId, entry, ui }: Readonly<{ sessionId: string; entry: RenameEntry; ui: SidebarUi }>): ReactElement {
  // The input starts with the name, selected and in focus (React calls this with null when the input leaves).
  const start = useCallback(
    (input: HTMLInputElement | null) => {
      if (!input) return;
      input.value = entry.initial;
      input.focus();
      input.select();
    },
    [entry],
  );
  const save = async (input: HTMLInputElement): Promise<void> => {
    if (entry.cancelled) return;
    const { session } = entry;
    const newName = input.value.trim();
    const fallback = session.aiTitle || session.summary;
    const nameToSave = newName && newName !== fallback ? newName : null;
    await window.api.renameSession(session.sessionId, nameToSave);
    session.name = nameToSave;
    ui.endRename(sessionId, entry, nameToSave || fallback);
  };
  return (
    <input
      type="text"
      className="session-rename-input"
      ref={start}
      onBlur={(e) => {
        void save(e.currentTarget);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          entry.cancelled = true;
          const { session } = entry;
          ui.endRename(sessionId, entry, session.name || session.aiTitle || session.summary);
        }
      }}
    />
  );
}

function toggleUnread(sessionId: string): void {
  if (env.responseReadySessions.has(sessionId)) env.clearUnread(sessionId);
  else env.markUnread(sessionId);
  env.refreshSidebar();
}

function fork(session: SidebarSession): void {
  // Find the project for this session
  const project = folderOfSession(session.sessionId);
  if (project) env.forkSession(session, project);
}

/** A click that the row itself does not get. */
const own =
  (act: () => void) =>
  (e: ReactMouseEvent): void => {
    e.stopPropagation();
    act();
  };

/** What the row and its buttons do. */
function rowHandlers(row: SessionRowData, session: SidebarSession, ui: SidebarUi) {
  return {
    onClick: () => {
      env.selectSession(session);
    },
    onPin: own(() => {
      void toggleSessionStar(session);
    }),
    onSummary: own(() => {
      ui.beginRename(row, session);
    }),
    onLeaveOut: own(() => {
      env.leaveOutOfSearch({ sessionId: session.sessionId });
    }),
    onStop: own(() => {
      stopOrDismiss(session.sessionId);
    }),
    onUnread: own(() => {
      toggleUnread(session.sessionId);
    }),
    onFork: own(() => {
      fork(session);
    }),
    onMore: (e: ReactMouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      const moreBtn = e.currentTarget;
      const menuItems = sessionMoreMenuItems(session, { anchor: moreBtn, rename: () => ui.beginRename(row, session) });
      env.showContextMenu(menuItems, { anchor: moreBtn });
    },
    onArchive: own(() => {
      void toggleArchive(session);
    }),
  };
}

/** A row with no record in sessionMap has no handlers. */
type RowHandlers = Partial<ReturnType<typeof rowHandlers>>;

interface PartProps {
  readonly row: SessionRowData;
  readonly handlers: RowHandlers;
}

/** The summary (or its rename input), the leave-out button and the pin. */
function RowHeader({ row, handlers, ui }: Readonly<PartProps & { ui: SidebarUi }>): ReactElement {
  const painter = usePainter();
  const id = row.sessionId;
  const renaming = ui.renaming.get(id);
  const summaryText = ui.overrides.get(id) ?? row.title;
  return (
    <div className="session-header">
      {renaming ? (
        <RenameInput sessionId={id} entry={renaming} ui={ui} />
      ) : (
        <div className="session-summary" onDoubleClick={handlers.onSummary}>
          {summaryText}
        </div>
      )}
      {row.leaveOut ? (
        <button type="button" className="session-exclude-btn" title="Leave out of this search" aria-label="Leave out of this search" onClick={handlers.onLeaveOut}>
          {htmlNodes(CLOSE_X)}
        </button>
      ) : null}
      <button type="button" className={'session-pin' + (row.starred ? ' pinned' : '')} title={row.pinTitle} aria-label={row.pinTitle} aria-pressed={row.starred ? 'true' : 'false'} style={row.pinColor ? painter.style({ color: row.pinColor }) : undefined} onClick={handlers.onPin}>
        {htmlNodes(row.starHtml)}
      </button>
    </div>
  );
}

/** Its folder: on the second line, or, when its project says where it is, on the third one, if there is room for it. */
function RowFolder({ row }: Readonly<{ row: SessionRowData }>): ReactElement | null {
  if (!row.folder) return null;
  return (
    <div className="session-folder" title={row.folder.title}>
      {row.folder.text}
    </div>
  );
}

/** The second line: what the session is doing, where it is, its agent, and who started it. */
function RowFacts({ row }: Readonly<{ row: SessionRowData }>): ReactElement {
  return (
    <div className="session-middle">
      <SessionStateMark activityOf={() => env.sessionActivity(row.session)} />
      <AwaitingMark sessionId={row.sessionId} />
      {row.owner ? (
        <span className="session-project" title={`Project: ${row.owner.name}`}>
          {row.owner.name}
        </span>
      ) : null}
      {row.owner ? null : <RowFolder row={row} />}
      {row.trackHtml ? <span className="session-track">{htmlNodes(row.trackHtml)}</span> : null}
      <SessionAgentMark session={row.session} size={14} />
      {row.scheduleChipHtml ? <span className="session-schedule-chip">{htmlNodes(row.scheduleChipHtml)}</span> : null}
      {row.launchChipHtml ? <span className="session-launch-chip">{htmlNodes(row.launchChipHtml)}</span> : null}
    </div>
  );
}

/** The third line: the CLI, the time and the messages, what the conversation and the pull request say, and the memory it uses. */
function RowMeta({ row }: Readonly<{ row: SessionRowData }>): ReactElement {
  const id = row.sessionId;
  return (
    <div className="session-meta">
      <span className="session-mark" title={row.markTitle}>
        <span className="session-mark-icon">{htmlNodes(row.markIconHtml)}</span>
      </span>
      <span className="session-time" title={row.timeTitle}>
        {row.timeText}
      </span>
      <ContextMeter sessionId={id} />
      <QuietMark sessionId={id} />
      <PullRequestMark sessionId={id} />
      <SendBackButton sessionId={id} session={row.session} />
      <LaterMark sessionId={id} />
      <FileConflictMark sessionId={id} />
      {row.owner && row.folder ? (
        <span className="session-folder-room">
          <RowFolder row={row} />
        </span>
      ) : null}
      <span {...row.ram.props}>{row.ram.text || null}</span>
    </div>
  );
}

function RowActions({ row, handlers }: PartProps): ReactElement {
  return (
    <div className="session-actions">
      {row.archiveButton ? (
        <button type="button" className="session-archive-btn" title={row.archiveTitle} aria-label={row.archiveTitle} onClick={handlers.onArchive}>
          {htmlNodes(ICONS.archive(16))}
        </button>
      ) : null}
      {row.forkButton ? (
        <button type="button" className="session-fork-btn" title="Fork session" aria-label="Fork session" onClick={handlers.onFork}>
          {htmlNodes(FORK)}
        </button>
      ) : null}
      <button type="button" className="session-unread-btn" title={row.unreadTitle} aria-label={row.unreadTitle} onClick={handlers.onUnread}>
        {htmlNodes(row.unreadIconHtml)}
      </button>
      <button type="button" className={'session-stop-btn' + (row.dismissible ? ' session-dismiss-btn' : '')} title={row.stopTitle} aria-label={row.stopTitle} onClick={handlers.onStop}>
        {htmlNodes(row.dismissible ? DISMISS_X : STOP_SQUARE)}
      </button>
      <button type="button" className="session-more-btn" title="More session actions" aria-label="More session actions" aria-haspopup="menu" onClick={handlers.onMore}>
        {htmlNodes(MORE)}
      </button>
    </div>
  );
}

export function SessionRow({ row: current, bound, ui, generation }: Readonly<RowProps>): ReactElement {
  const id = current.sessionId;
  // A row with a rename open is not drawn again: it shows what it showed when the rename began.
  const row = ui.frozen.get(id) ?? current;
  const frozen = ui.frozen.has(id);
  const className = row.className + (row.active ? ' active' : '');
  const ref = useEnforcedClass<HTMLDivElement>(className, frozen, generation);
  const handlers: RowHandlers = bound ? rowHandlers(row, bound, ui) : {};
  return (
    <div className={className} id={row.id} data-session-id={id} ref={ref} onClick={handlers.onClick}>
      <div className="session-row">
        <RowHeader row={row} handlers={handlers} ui={ui} />
        <RowFacts row={row} />
        <div className="session-footer">
          <RowMeta row={row} />
          <RowActions row={row} handlers={handlers} />
        </div>
      </div>
    </div>
  );
}
