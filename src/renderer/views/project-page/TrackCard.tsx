// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A track's card on the project's Overview (legacy buildTrackCard): its heading, the session rows,
// the foot ("+ N more", the archived toggle) and the archived list. On the Overview the card is a
// component of the page's tree (<TrackCard>), drawn again in place when its sessions change
// (redrawTrackCard); buildTrackCard returns a card of its own (the `.tcard` element is its root's
// container) for the callers that want an element. The session rows are the list's <SessionRow>
// (views/projects/session-row.tsx), in the card's tree, after the heading where the legacy card had them.
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode, MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { harnessIcon, harnessLabel } from '../../ui/utils';
import { mountIsland } from '../../app/mount';
import { isSetAside } from '../../state/session-later';
import { call, state } from './shell-page';
import { isPathInside, pathBasename } from '../projects/helpers';
import { sessionRowViews } from '../projects/list-env';
import { htmlElements } from './html-elements';
import { own } from './shell-calls';
import { ui } from './shell-state';
import type { ShellProject, ShellSession, ShellTrack } from './shell-state';
import { usePainter } from '../../theme/react';
import { present } from '../../../common/present';
import { elementOf } from '../../ui/event-target';

export interface TrackCardModel {
  project: ShellProject;
  track: ShellTrack | null;
  key: string;
  sessions: ShellSession[];
  /** A finished track: just its heading, unless the user opens it. */
  done: boolean;
  collapsed: boolean;
  /** How many of the sessions the card lists before "+ N more". */
  shown: number;
  archived: ShellSession[];
  archivedOpen: boolean;
  /** Where the track works, for the heading. */
  cwdLabel: string;
  stateDotHtml: string;
  color: string;
}

interface TrackCardPartsProps {
  model: TrackCardModel;
  onToggle: () => void;
  onArchived: () => void;
}

/** A session's row in a card (the archived ones dimmed). */
function CardSessionRow({ project, session, archived = false }: Readonly<{ project: ShellProject; session: ShellSession; archived?: boolean }>): ReactElement {
  const SessionRow = sessionRowViews().SessionRow;
  return <SessionRow project={project} session={session} showTrack={false} className={archived ? 'pane-session tcard-session pane-session--archived' : 'pane-session tcard-session'} hoverPreview statusPatch />;
}

/** The heading's buttons keep their own jobs: a click on one is not a click on the heading. */
const fromButton = (e: MouseEvent): boolean => !!present(elementOf(e.target), 'click target').closest('button');

/** A finished track's chevron, the state dot, the name, where it works and, folded, how many sessions it has. */
function CardTitle({ model }: Readonly<{ model: TrackCardModel }>): ReactElement {
  const painter = usePainter();
  const { track, sessions, done, collapsed, cwdLabel, stateDotHtml, color } = model;
  return (
    <>
      {done ? (
        <span className="tcard-chevron">
          <Icon svg={collapsed ? PICONS.chevronRight(10) : PICONS.chevronDown(10)} />
        </span>
      ) : null}
      {htmlElements(stateDotHtml)}
      <span className="tcard-name" style={painter.style({ color })}>
        {track ? track.name : 'General'}
        {done ? <span className="project-done-chip">done</span> : null}
      </span>
      <span className="tcard-meta mono">{track ? cwdLabel : 'sessions not in a track'}</span>
      {collapsed && sessions.length ? <span className="tcard-meta">{`${sessions.length} session${sessions.length === 1 ? '' : 's'}`}</span> : null}
    </>
  );
}

/** The CLI chip, New session and the track's menu. */
function CardButtons({ model }: Readonly<{ model: TrackCardModel }>): ReactElement {
  const { project, track } = model;
  return (
    <>
      {track?.cli ? (
        <span className={`ws-chip ws-chip--cli ${track.cli}`} title={harnessLabel(track.cli)}>
          {htmlElements(harnessIcon(track.cli, 12))}
        </span>
      ) : null}
      <button
        type="button"
        className="ws-ghost ws-ghost--sm tcard-new"
        onClick={(e) => {
          void call.launchFromTrack(project, track, e.currentTarget);
        }}
      >
        <Icon svg={PICONS.plus(11)} />
        <span>New session</span>
      </button>
      {track ? (
        <button
          type="button"
          className="tcard-more"
          title="Track menu"
          onClick={(e) => {
            e.stopPropagation();
            call.showContextMenu(call.trackMenuItems(project, track), { anchor: e.currentTarget });
          }}
        >
          <Icon svg={PICONS.dots(13)} />
        </button>
      ) : null}
    </>
  );
}

function CardHead({ model, onToggle }: Readonly<Pick<TrackCardPartsProps, 'model' | 'onToggle'>>): ReactElement {
  const { done } = model;
  return (
    <div
      className={`tcard-h${done ? ' tcard-h--toggle' : ''}`}
      onClick={
        done
          ? (e) => {
              if (!fromButton(e)) onToggle();
            }
          : undefined
      }
    >
      <CardTitle model={model} />
      <span className="ws-flex"></span>
      <CardButtons model={model} />
    </div>
  );
}

/** "+ N more" and the archived toggle, under the session rows. */
function CardFoot({ model, onArchived }: Readonly<Pick<TrackCardPartsProps, 'model' | 'onArchived'>>): ReactElement {
  const { project, key, sessions, shown, archived, archivedOpen } = model;
  const more = sessions.length - shown;
  return (
    <div className="tcard-f">
      {more > 0 ? <button type="button" className="ws-ghost ws-ghost--muted tcard-more-sessions" onClick={() => own.showTrackInDrawer(project, key)}>{`+ ${more} more`}</button> : null}
      <span className="ws-flex"></span>
      {archived.length ? (
        // Archived sessions of this track sit under the foot, closed until asked for.
        <button type="button" className={`ws-ghost ws-ghost--muted tcard-archived${archivedOpen ? ' open' : ''}`} onClick={onArchived}>
          <Icon svg={PICONS.archive(11)} />
          <span>{`${archived.length} archived`}</span>
        </button>
      ) : null}
    </div>
  );
}

/** What an open card shows: its session rows, the foot and the archived list. */
function CardBody({ model, onArchived }: Readonly<Pick<TrackCardPartsProps, 'model' | 'onArchived'>>): ReactElement {
  const { project, track, sessions, shown, archived, archivedOpen } = model;
  return (
    <>
      {sessions.slice(0, shown).map((s) => (
        <CardSessionRow key={s.sessionId} project={project} session={s} />
      ))}
      {sessions.length ? null : <div className="tcard-empty">{track ? 'No sessions yet.' : 'Nothing here. Sessions started from the header land here.'}</div>}
      {sessions.length > shown || archived.length ? (
        // Nothing left to show in the foot once New session moved up to the head.
        <CardFoot model={model} onArchived={onArchived} />
      ) : null}
      {archived.length && archivedOpen ? (
        <div className="tcard-archived-list">
          {archived.map((s) => (
            <CardSessionRow key={s.sessionId} project={project} session={s} archived />
          ))}
        </div>
      ) : null}
    </>
  );
}

function TrackCardParts({ model, onToggle, onArchived }: Readonly<TrackCardPartsProps>): ReactElement {
  return (
    <>
      <CardHead model={model} onToggle={onToggle} />
      {model.collapsed ? null : <CardBody model={model} onArchived={onArchived} />}
    </>
  );
}

/** Where a track works, for its heading. */
function trackCwdLabel(project: ShellProject, track: ShellTrack | null): string {
  if (track?.cwd) {
    if (!isPathInside(track.cwd, project.root)) return pathBasename(track.cwd);
    return track.cwd === project.root ? 'project folder' : track.cwd.slice(project.root.length + 1);
  }
  return project.defaultCwd ? pathBasename(project.defaultCwd) : 'project folder';
}

/** The ids and states of a track's sessions: what a session-only refresh compares to tell whether the card has to be rebuilt. */
export function cardSessionKey(sessions: ShellSession[]): string {
  return sessions.map((s) => s.sessionId + ':' + call.sessionState(s)).join('|');
}

/** A track's live sessions, the most recent first and those set aside until later after the others ('general' is the project's sessions outside every track). */
export function sessionsOfTrack(project: ShellProject, trackKey: string): ShellSession[] {
  const list = trackKey === 'general' || !trackKey ? project.sessions : present(project.tracks, 'tracks').find((t) => t.id === trackKey)?.sessions || [];
  return list.filter((s) => !s.archived).sort((a, b) => Number(isSetAside(a)) - Number(isSetAside(b)) || call.sessionEventTime(b) - call.sessionEventTime(a));
}

export function buildCardSessionRow(project: ShellProject, session: ShellSession): HTMLElement {
  return call.buildSessionRow(project, session, { showTrack: false, className: 'pane-session tcard-session', hoverPreview: true });
}

/** What a card shows, and its element's class and data, worked out as buildTrackCard did. */
interface TrackCardDraw {
  model: TrackCardModel;
  className: string;
  sessionKey: string;
  doneKey: string;
  archivedKey: string;
}

function trackCardDraw(project: ShellProject, track: ShellTrack | null): TrackCardDraw {
  const key = track ? track.id : 'general';
  const sessions = own.sessionsOfTrack(project, key);
  const done = track?.status === 'done';
  // A done track is finished work: just its heading, unless the user opens it.
  const doneKey = `${project.id}:${key}`;
  const collapsed = done && !ui().doneCardsOpen[doneKey];
  const className = 'tcard' + (track ? '' : ' tcard--general') + (done ? ' tcard--done' : '') + (collapsed ? ' tcard--collapsed' : '');
  // What this card is showing, so a session-only refresh can tell whether it
  // has to be drawn again at all (applySessionStatus).
  const sessionKey = own.cardSessionKey(sessions);
  const shown = collapsed ? 0 : Math.min(sessions.length, state.visibleSessionCount());
  const archivedKey = `card:${project.id}:${key}`;
  const archived = collapsed ? [] : call.archivedSessionsOf(project, key);
  const archivedOpen = !!ui().archivedOpen[archivedKey];
  const model: TrackCardModel = {
    project,
    track,
    key,
    sessions,
    done,
    collapsed,
    shown,
    archived,
    archivedOpen,
    cwdLabel: trackCwdLabel(project, track),
    stateDotHtml: call.stateDot(call.groupState(sessions)),
    color: call.trackColors(project, track).fg,
  };
  return { model, className, sessionKey, doneKey, archivedKey };
}

/** Open a done card that is folded, fold one that is open. */
function toggleDone(doneKey: string, card: Readonly<Pick<TrackCardModel, 'collapsed'>>): void {
  if (card.collapsed) ui().doneCardsOpen[doneKey] = true;
  else Reflect.deleteProperty(ui().doneCardsOpen, doneKey);
}

/** Open or close a card's archived list; the page is drawn again. */
function toggleArchived(archivedKey: string, archivedOpen: boolean): void {
  if (archivedOpen) Reflect.deleteProperty(ui().archivedOpen, archivedKey);
  else ui().archivedOpen[archivedKey] = true;
  call.saveProjectsUi();
  // A sessions-only refresh just patches status; the card has to be drawn again.
  own.refreshProjectViews();
}

function trackMenuAt(project: ShellProject, track: ShellTrack, e: { preventDefault(): void; clientX: number; clientY: number }): void {
  e.preventDefault();
  call.showContextMenu(call.trackMenuItems(project, track), { x: e.clientX, y: e.clientY });
}

/** What a card is of. */
interface CardOf {
  project: ShellProject;
  track: ShellTrack | null;
}

/** The page's cards drawn by React, by element: how to draw one again in place, with the project as it is now when that is given. */
const cardRedraws = new WeakMap<Element, (now?: CardOf) => void>();

/** A track's card in the Overview's tree. */
export function TrackCard(given: Readonly<CardOf>): ReactElement {
  const [, redraw] = useState(0);
  // A refresh of the sessions alone brings another project here, not to what drew the card: it holds until the card is given a new one.
  const [fresh, setFresh] = useState<{ now: CardOf; from: ShellProject } | null>(null);
  const { project, track } = fresh?.from === given.project ? fresh.now : given;
  const from = useRef(given.project);
  useLayoutEffect(() => {
    from.current = given.project;
  });
  const card = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = card.current;
    /* v8 ignore if -- the card is attached before its layout effect runs */
    if (!el) return undefined;
    cardRedraws.set(el, (now) =>
      flushSync(() => {
        redraw((n) => n + 1);
        if (now) setFresh({ now, from: from.current });
      }),
    );
    return () => {
      cardRedraws.delete(el);
    };
  }, []);
  const { model, className, sessionKey, doneKey, archivedKey } = trackCardDraw(project, track);
  return (
    <div ref={card} className={className} data-track-key={model.key} data-project-id={project.id} data-session-key={sessionKey} onContextMenu={track ? (e) => trackMenuAt(project, track, e) : undefined}>
      <TrackCardParts
        model={model}
        onToggle={() => {
          toggleDone(doneKey, model);
          redraw((n) => n + 1);
        }}
        onArchived={() => {
          toggleArchived(archivedKey, model.archivedOpen);
          redraw((n) => n + 1);
        }}
      />
    </div>
  );
}

/** The Overview's cards: General first, then the live tracks, the finished ones below, each in its own order. */
export function TrackCards({ project }: Readonly<{ project: ShellProject }>): ReactNode {
  const tracks = project.tracks || [];
  const byDoneLast = [...tracks.filter((t) => t.status !== 'done'), ...tracks.filter((t) => t.status === 'done')];
  return (
    <>
      <TrackCard key="general" project={project} track={null} />
      {byDoneLast.map((track) => (
        <TrackCard key={track.id} project={project} track={track} />
      ))}
    </>
  );
}

/** Draw a card of the Overview's tree again in place (its sessions changed); false for a card that is not one. */
export function redrawTrackCard(card: Element, now?: CardOf): boolean {
  const redraw = cardRedraws.get(card);
  if (!redraw) return false;
  redraw(now);
  return true;
}

export function buildTrackCard(project: ShellProject, track: ShellTrack | null): HTMLElement {
  const { model, className, sessionKey, doneKey, archivedKey } = trackCardDraw(project, track);
  const card = document.createElement('div');
  card.className = className;
  card.dataset.trackKey = model.key;
  card.dataset.projectId = project.id;
  card.dataset.sessionKey = sessionKey;
  mountIsland(
    card,
    <TrackCardParts
      model={model}
      onToggle={() => {
        toggleDone(doneKey, model);
        card.replaceWith(own.buildTrackCard(project, track));
      }}
      onArchived={() => toggleArchived(archivedKey, model.archivedOpen)}
    />,
    { sync: true },
  );
  if (track) card.oncontextmenu = (e) => trackMenuAt(project, track, e);
  return card;
}
