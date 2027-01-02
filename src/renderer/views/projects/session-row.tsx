// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The J row (a session's row in the drawers, the "No project" list, the search results and the
// project page's track cards) and the "Archived · N" section, as React (legacy projects-view.js:
// buildSessionRow, buildArchivedSection). `SessionRow` renders the whole row in a React tree;
// `buildSessionRow` (helpers.ts) keeps its signature for the classic callers: the row element it
// returns is the root of the same parts (SessionRowParts), so their buttons work wherever it is put.
import { useRef } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactElement, ReactNode } from 'react';
import { present } from '../../../common/present';
import { isAwaiting } from '../../state/session-awaiting';
import { useSessionStatusVersion } from '../../state/session-status';
import { AwaitingMark } from '../../ui/AwaitingMark';
import { ContextMeter } from '../../ui/ContextMeter';
import { SessionAgentMark, type AgentOfSession } from '../agent-profiles/session-agent';
import { LaterMark } from '../../ui/LaterMark';
import { PullRequestMark } from '../../ui/PullRequestMark';
import { SendBackButton } from '../unattended/SendBack';
import { QuietMark } from '../../ui/QuietMark';
import { SessionStateMark } from '../../ui/SessionStateMark';
import { cliCanFork, escapeAttr, escapeHtml, formatDate } from '../../ui/utils';
import type { HelpersEnv } from './env';
import type { HoverPreview } from './hover-preview';
import { htmlNodes, propsOf } from './html-nodes';
import type { ArchivedSectionProps, SessionRowOptions, SessionRowProject, SessionRowProps, SessionRowViews } from './list-env';
import type { SessionLaunches } from './session-launches';
import { usePainter } from '../../theme/react';
import type { PSession, PTrack, TracksOf } from './types';

/** What the row asks of the other helpers. */
export interface RowHelpers {
  sessionActivity(session: PSession): string;
  trackTagHtml(project: TracksOf, track: PTrack | null | undefined): string;
  cliLabel(session: PSession): string;
  cliIcon(session: PSession, size?: number): string;
  sessionTitle(session: PSession): string;
  toggleArchiveSession(session: PSession): Promise<void>;
  saveProjectsUi(): void;
}

/** What a row shows, worked out from the session's state when it renders. */
export interface SessionRowModel {
  id: string;
  /** The row's classes: the given ones, here, the state ones, has-fork, has-ram. */
  className: string;
  title: string;
  /** What the session is doing now. */
  activityOf: () => string;
  /** On the second line: its track, then who started it: a scheduled task, a session, an app, and how many it started. */
  trackHtml: string;
  startHtml: string;
  /** The third line: the CLI, the time, the messages. */
  metaHtml: string;
  /** The agent it is of, for a session that has one. */
  agent?: AgentOfSession;
  dismissible: boolean;
  archive: boolean;
  archiveTitle: string;
  /** A terminal that runs: it has no Archive, and Stop takes its place. */
  stop: boolean;
  fork: boolean;
  pinned: boolean;
  pinTitle: string;
  pinColor: string;
  starSvg: string;
  /** The memory element as the shell painted it (app/shell/status-bar.ts): its attributes (as props) and text. */
  ram: { props: Record<string, unknown>; text: string };
}

export const STOP_ICON = '<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="2" width="8" height="8" rx="1"/></svg>';

/**
 * The app's colour of a row's star, as paintPaneStar (helpers.ts) last wrote it on the row's own
 * element ('' when not pinned): the row draws it in the theme's terms again when the theme changes.
 */
const paneStarColors = new WeakMap<Element, string>();

/** paintPaneStar wrote `color` on the star `pin`. */
export function keepStarColor(pin: Element, color: string): void {
  paneStarColors.set(pin, color);
}

/** True for an element a React tree renders (updated by rendering, not by hand). */
export function isReactOwned(el: Element): boolean {
  return Object.keys(el).some((key) => key.startsWith('__reactFiber$'));
}

export interface SessionRowHandlers {
  onArchive: (e: ReactMouseEvent) => void;
  onFork: (e: ReactMouseEvent) => void;
  onPin: (e: ReactMouseEvent) => void;
}

const canStop = (env: HelpersEnv, session: PSession): boolean => session.type === 'terminal' && env.isSessionRunning(session.sessionId);

/** Stop, where a session has archive: a terminal that runs is stopped from its row, after a yes. */
function StopButton({ shown, noArchive, onStop }: Readonly<{ shown: boolean; noArchive: boolean | undefined; onStop: () => void }>): ReactElement | null {
  if (!shown || noArchive) return null;
  return (
    <button
      type="button"
      className="pane-row-archive pane-row-stop"
      title="Stop terminal"
      aria-label="Stop terminal"
      onClick={(e) => {
        e.stopPropagation();
        onStop();
      }}
    >
      {htmlNodes(STOP_ICON)}
    </button>
  );
}

/** What the rows are built from. */
interface RowDeps {
  readonly env: HelpersEnv;
  readonly h: RowHelpers;
  readonly launches: SessionLaunches;
  readonly hover: HoverPreview;
}

const awaitingClass = (id: string): string => (isAwaiting(id) ? 'session-awaiting' : '');

/** The same state classes the Sessions tab uses, so the two rows read alike. */
function rowStateClasses(env: HelpersEnv, id: string): string {
  return [
    env.isSessionRunning(id) ? 'running' : '',
    env.attentionSessions !== undefined && env.attentionSessions.has(id) ? 'needs-attention' : '',
    env.responseReadySessions !== undefined && env.responseReadySessions.has(id) ? 'response-ready' : '',
    env.sessionBusyState !== undefined && env.sessionBusyState.get(id) === true ? 'cli-busy' : '',
    env.sessionSubagentState !== undefined && env.sessionSubagentState.get(id) === true ? 'subagent-busy' : '',
    awaitingClass(id),
  ]
    .filter(Boolean)
    .join(' ');
}

/** The track's label, or the one of a track since deleted. */
function trackPart({ h }: RowDeps, project: SessionRowProject, session: PSession, showTrack: boolean): string {
  const track = session.trackId ? (project.tracks || []).find((t) => t.id === session.trackId) : null;
  if (!track && session.formerTrackName) {
    return `<span class="pane-tag" title="Previously in a deleted track">Formerly: ${escapeHtml(session.formerTrackName)}</span>`;
  }
  return showTrack ? h.trackTagHtml(project, track) : '';
}

/** The CLI mark, same as the status bar: the logo says which CLI, no word needed. */
function cliMark({ h }: RowDeps, session: PSession): string {
  return `<span class="pane-cli-icon${session.runtime && session.runtime !== 'claude' && session.type !== 'terminal' ? ' is-' + escapeAttr(session.runtime) : ''}${session.type === 'terminal' ? ' is-terminal' : ''}" title="${escapeAttr(h.cliLabel(session))}">${h.cliIcon(session, 12)}</span>`;
}

/** Who started it: the scheduled task and when it fired, or what launched it, and how many it launched. */
function rowStartHtml({ env, launches }: RowDeps, session: PSession): string {
  const schedule = session.scheduleId && typeof env.scheduleChipHtml === 'function' ? env.scheduleChipHtml(session) : '';
  return schedule + launches.launchChipHtml(session, launches.currentLaunchIndex());
}

/** The third line: the CLI, the last message's time (when it started, for a session with no transcript yet) and how many messages. */
function rowMetaHtml(deps: RowDeps, session: PSession, counted: boolean): string {
  const { env } = deps;
  const time = `<span>${escapeHtml(formatDate(new Date(session.modified || env.sessionEventTime(session))))}</span>`;
  const messages = counted && session.messageCount ? `<span class="pane-sep">·</span><span>${session.messageCount} msgs</span>` : '';
  return cliMark(deps, session) + time + messages;
}

const archiveWord = (session: PSession): string => (session.archived ? 'Unarchive' : 'Archive');

/** The floating buttons, shown on hover: archive or unarchive (or dismiss a session that never started), and fork just right of it, as on the Sessions tab. */
function rowButtons(env: HelpersEnv, session: PSession): Pick<SessionRowModel, 'dismissible' | 'archive' | 'archiveTitle' | 'fork'> {
  const dismissible = typeof env.isDismissibleSession === 'function' && env.isDismissibleSession(session.sessionId);
  return {
    dismissible,
    // A session that never started has nothing to archive.
    archive: dismissible || session.type !== 'terminal',
    archiveTitle: dismissible ? 'Dismiss' : archiveWord(session),
    fork: !dismissible && session.type !== 'terminal' && cliCanFork(session.runtime),
  };
}

/** The star, at the right of the title's line, as on the Sessions tab. */
function rowStar(env: HelpersEnv, session: PSession): Pick<SessionRowModel, 'pinned' | 'pinTitle' | 'pinColor' | 'starSvg'> {
  const pinned = !!session.starred;
  return {
    pinned,
    pinTitle: pinned ? 'Unpin session' : 'Pin session',
    pinColor: pinned ? env.sessionStarColor(session) : '',
    starSvg: env.starIconSvg(pinned, 13),
  };
}

/**
 * Under the star and the archive button: what the live session uses (status-bar.ts paints it, here
 * on a stand-in to learn what it shows; it paints the row's own one later on).
 */
function rowRam(env: HelpersEnv, id: string): { ram: SessionRowModel['ram']; hasRam: boolean } {
  const holder = document.createElement('div');
  const probe = env.sessionMemoryElement(id);
  holder.appendChild(probe);
  env.paintSessionMemory(probe);
  return { ram: { props: propsOf(probe), text: probe.textContent || '' }, hasRam: holder.classList.contains('has-ram') };
}

/** The row's parts, in the order buildSessionRow worked them out. */
function rowModel(deps: RowDeps, project: SessionRowProject, session: PSession, { showTrack = true, className = 'pane-session' }: SessionRowOptions): SessionRowModel {
  const { env, h } = deps;
  const id = session.sessionId;
  const stateClasses = rowStateClasses(env, id);
  const rowClass = className + (id === env.activeSessionId ? ' here' : '') + (stateClasses ? ' ' + stateClasses : '');
  // The counter's setting is the sidebar's: a track card of the project page keeps it.
  const counted = !env.hideSidebarMessageCount || className.includes('tcard-session');
  const title = h.sessionTitle(session);
  const buttons = rowButtons(env, session);
  const star = rowStar(env, session);
  const { ram, hasRam } = rowRam(env, id);
  return {
    id,
    className: rowClass + (buttons.fork ? ' has-fork' : '') + (hasRam ? ' has-ram' : ''),
    title,
    activityOf: () => h.sessionActivity(env.sessionMap.get(id) ?? session),
    trackHtml: trackPart(deps, project, session, showTrack),
    startHtml: rowStartHtml(deps, session),
    metaHtml: rowMetaHtml(deps, session, counted),
    ...(session.agentId ? { agent: { agentId: session.agentId, agentName: session.agentName } } : {}),
    ...buttons,
    stop: canStop(env, session),
    ...star,
    ram,
  };
}

/** The buttons' handlers (a row with the hover preview hides it first). */
function rowHandlers({ env, h, hover }: RowDeps, session: PSession, model: SessionRowModel, hoverPreview: boolean): SessionRowHandlers {
  const id = session.sessionId;
  return {
    onArchive(e) {
      e.stopPropagation();
      if (model.dismissible) env.dismissSession(id);
      else void h.toggleArchiveSession(session);
    },
    onFork(e) {
      e.stopPropagation();
      if (hoverPreview) hover.hideSessionHoverPreview(id);
      env.forkSessionInPlace(session);
    },
    onPin(e) {
      e.stopPropagation();
      if (hoverPreview) hover.hideSessionHoverPreview(id);
      env.toggleSessionStar(session);
    },
  };
}

/** What a change of the sessions' states does to a row as it was made: a terminal's Stop follows the state, the star a pin set elsewhere. */
function patchedRowModel({ env }: RowDeps, model: SessionRowModel): SessionRowModel {
  const session = env.sessionMap.get(model.id);
  if (!session) return model;
  const next = model.stop === canStop(env, session) ? model : { ...model, stop: !model.stop };
  return model.pinned === !!session.starred ? next : { ...next, ...rowStar(env, session) };
}

/** The two lines under the title: what the session is doing, its track, its agent and who started it; then its figures and marks. */
function RowLines({ model }: Readonly<{ model: SessionRowModel }>): ReactElement {
  return (
    <>
      <span className="pane-facts">
        <SessionStateMark activityOf={model.activityOf} />
        <AwaitingMark sessionId={model.id} />
        {htmlNodes(model.trackHtml)}
        <SessionAgentMark session={model.agent} size={14} />
        {htmlNodes(model.startHtml)}
      </span>
      <span className="pane-meta">
        {htmlNodes(model.metaHtml)}
        <ContextMeter sessionId={model.id} />
        <QuietMark sessionId={model.id} />
        <PullRequestMark sessionId={model.id} />
        <SendBackButton sessionId={model.id} session={model.agent} />
        <LaterMark sessionId={model.id} />
      </span>
    </>
  );
}

function makeRowParts({ env, hover }: RowDeps) {
  /** Everything inside the row element: title, what it is and who started it, its figures, archive (or a terminal's stop), fork, star, memory, then `children`. */
  return function SessionRowParts({ model, handlers, noArchive, children }: { model: SessionRowModel; handlers: SessionRowHandlers; noArchive?: boolean | undefined; children?: ReactNode }): ReactElement {
    const painter = usePainter();
    const pin = useRef<HTMLButtonElement>(null);
    // A star painted since by paintPaneStar (a row of buildSessionRow, whose model stays as built) keeps its colour.
    const pinColor = (pin.current ? paneStarColors.get(pin.current) : undefined) ?? model.pinColor;
    return (
      <>
        <span className="pane-title">{model.title}</span>
        <RowLines model={model} />
        {model.archive && !noArchive ? (
          <button type="button" className="pane-row-archive" title={model.archiveTitle} onClick={handlers.onArchive}>
            {htmlNodes(model.dismissible ? present(env.PICONS.x, 'x icon')(12) : present(env.PICONS.archive, 'archive icon')(12))}
          </button>
        ) : null}
        <StopButton
          shown={model.stop}
          noArchive={noArchive}
          onStop={() => {
            hover.hideSessionHoverPreview(model.id);
            env.confirmAndStopSession(model.id);
          }}
        />
        {model.fork ? (
          <button type="button" className="pane-row-fork" title="Fork session" aria-label="Fork session" onClick={handlers.onFork}>
            {htmlNodes(present(env.PICONS.fork, 'fork icon')(12))}
          </button>
        ) : null}
        <button type="button" className={'pane-pin' + (model.pinned ? ' pinned' : '')} title={model.pinTitle} aria-label={model.pinTitle} aria-pressed={model.pinned} style={pinColor ? painter.style({ color: pinColor }) : undefined} onClick={handlers.onPin} ref={pin}>
          {htmlNodes(model.starSvg)}
        </button>
        <span {...model.ram.props}>{model.ram.text || null}</span>
        {children}
      </>
    );
  };
}

type RowParts = ReturnType<typeof makeRowParts>;

function makeRowView(deps: RowDeps, SessionRowParts: RowParts) {
  const { env, hover } = deps;
  /** A session's row as `model` says. */
  return function SessionRowView({ session, model, hoverPreview = false, extraClass, rowProps, noArchive, children }: Omit<SessionRowProps, 'project' | 'showTrack' | 'className'> & { model: SessionRowModel }): ReactElement {
    const handlers = rowHandlers(deps, session, model, hoverPreview);
    const id = session.sessionId;
    return (
      <div
        className={model.className + (extraClass ? ' ' + extraClass : '')}
        data-session-id={id}
        onClick={() => {
          if (hoverPreview) hover.hideSessionHoverPreview(id);
          env.selectSession(session);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (hoverPreview) hover.hideSessionHoverPreview(id);
          env.showContextMenu(env.sessionMenuItems(session), { x: e.clientX, y: e.clientY });
        }}
        onMouseEnter={hoverPreview ? (e) => hover.enterSessionRow(e.currentTarget, session) : undefined}
        onMouseLeave={hoverPreview ? () => hover.hideSessionHoverPreview(id) : undefined}
        {...rowProps}
      >
        <SessionRowParts model={model} handlers={handlers} noArchive={noArchive}>
          {children}
        </SessionRowParts>
      </div>
    );
  };
}

type RowView = ReturnType<typeof makeRowView>;

function makeSessionRow(deps: RowDeps, SessionRowView: RowView) {
  /**
   * A session's row, worked out again each time it renders (and when the sessions' states change).
   * With `statusPatch`, a row as buildSessionRow's element was: its parts as worked out when its parent
   * drew it, and a change of the sessions' states only patches its Stop and its star, as
   * updateProjectStatusDots patches an element row (the project page's track cards).
   */
  return function SessionRow(props: SessionRowProps): ReactElement {
    const { project, session, showTrack, className, statusPatch, ...rest } = props;
    useSessionStatusVersion();
    const drawn = useRef<{ props: SessionRowProps; model: SessionRowModel } | null>(null);
    if (!statusPatch) return <SessionRowView session={session} model={rowModel(deps, project, session, { showTrack, className })} {...rest} />;
    // The same props object: the row renders for a status change, not because its parent drew it.
    if (!drawn.current || drawn.current.props !== props) drawn.current = { props, model: rowModel(deps, project, session, { showTrack, className }) };
    else drawn.current = { props, model: patchedRowModel(deps, drawn.current.model) };
    return <SessionRowView session={session} model={drawn.current.model} {...rest} />;
  };
}

function makeArchivedSections({ env, h }: RowDeps, SessionRowView: RowView, SessionRow: ReturnType<typeof makeSessionRow>) {
  /** The closed-by-default "Archived · N" section: a hairline, a toggle line, and the dimmed rows when open. */
  function ArchivedSection(props: Readonly<ArchivedSectionProps>): ReactElement {
    return (
      <div className="archived-sec">
        <ArchivedSectionParts {...props} />
      </div>
    );
  }

  /** What the section holds: its toggle, and its rows when open. */
  function ArchivedSectionParts({ project, sessions, sectionKey, options: { showTrack, rowClass }, rowModels }: ArchivedSectionProps & { rowModels?: SessionRowModel[] }): ReactElement {
    const open = !!env.projectsUi.archivedOpen[sectionKey];
    // Rows whose models buildArchivedSection worked out are drawn from them; else each works out its own.
    const rows = (): ReactElement[] => {
      if (rowModels) return sessions.map((s, i) => <SessionRowView key={s.sessionId} session={s} model={present(rowModels[i], 'model of the row')} />);
      return sessions.map((s) => <SessionRow key={s.sessionId} project={project} session={s} showTrack={showTrack} className={rowClass} />);
    };
    return (
      <>
        <button
          type="button"
          className={'archived-toggle' + (open ? ' open' : '')}
          onClick={() => {
            if (open) Reflect.deleteProperty(env.projectsUi.archivedOpen, sectionKey);
            else env.projectsUi.archivedOpen[sectionKey] = true;
            h.saveProjectsUi();
            env.refreshProjectViews({ reason: 'sessions' });
          }}
        >
          {htmlNodes(present(env.PICONS.chevronRight, 'chevron icon')(9))}
          <span>Archived</span>
          <b>{sessions.length}</b>
        </button>
        {open ? rows() : null}
      </>
    );
  }

  return { ArchivedSection, ArchivedSectionParts };
}

export function createSessionRowViews(env: HelpersEnv, h: RowHelpers, launches: SessionLaunches, hover: HoverPreview) {
  const deps: RowDeps = { env, h, launches, hover };
  const SessionRowParts = makeRowParts(deps);
  const SessionRowView = makeRowView(deps, SessionRowParts);
  const SessionRow = makeSessionRow(deps, SessionRowView);
  const { ArchivedSection, ArchivedSectionParts } = makeArchivedSections(deps, SessionRowView, SessionRow);
  const sessionRowModel = (project: SessionRowProject, session: PSession, options: SessionRowOptions): SessionRowModel => rowModel(deps, project, session, options);
  const sessionRowHandlers = (session: PSession, model: SessionRowModel, hoverPreview: boolean): SessionRowHandlers => rowHandlers(deps, session, model, hoverPreview);

  const views: SessionRowViews & {
    SessionRowParts: typeof SessionRowParts;
    ArchivedSectionParts: typeof ArchivedSectionParts;
    sessionRowModel: typeof sessionRowModel;
    sessionRowHandlers: typeof sessionRowHandlers;
  } = { SessionRow, ArchivedSection, SessionRowParts, ArchivedSectionParts, sessionRowModel, sessionRowHandlers };
  return views;
}

export type SessionRowViewsOf = ReturnType<typeof createSessionRowViews>;
