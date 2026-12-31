// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's project list as one live React tree (legacy projects-view.js, "Sidebar: the project
// list", "a project's sessions drawer", "sessions that belong to no project"): the toolbar, the
// sections and their rows, the drawers and the search's session rows, keyed by their ids, so a
// render keeps the focused button and an open drawer the way the old DOM-patching render did. What a row shows is the
// RowData renderProjectList (or a targeted update) computed; a drawer's content is the element its
// last refresh made, so the list's other renders leave it as it is (list-render.ts, drawers-render.ts).
import { present } from '../../../common/present';
import type { MouseEvent as ReactMouseEvent, ReactElement, ReactNode } from 'react';
import { PICONS } from '../../ui/icons';
import { shortProjectPath } from '../../ui/utils';
import { LATER_FOLDER, NO_PROJECT, PANE_GROUP_LIMIT, groupSessions, otherFolderOpen, paneGroupMode, sessionsWithoutProject } from './drawers-model';
import { HtmlElement, htmlNodes } from './html-nodes';
import { listActions } from './list-actions';
import { E, standIn } from './list-env';
import { withReveal } from '../sidebar/reveal';
import type { RowData } from './list-rows';
import { useOrderRow } from './order-row';
import { SplitRows } from './SplitRows';
import { foldSplit, splitFolded } from './split-folds';
import { itemSessions, shownItems, splitTarget } from './split-groups';
import type { SplitGroup } from './split-groups';
import type { PProject, PSession } from './types';
import { usePainter } from '../../theme/react';

/** One child of the list, in order. */
export type ListEntry = { kind: 'toolbar' } | { kind: 'empty'; text: string } | { kind: 'section'; id: string; className: string; text: string; toggle: boolean; other?: boolean; open?: boolean } | { kind: 'row'; id: string } | { kind: 'drawer'; id: string } | { kind: 'other-drawer' } | { kind: 'search'; key: string };

export interface ListModel {
  entries: ListEntry[];
  rows: Map<string, RowData>;
  /** A drawer's content (by project id, or 'other'), as its last refresh made it. */
  drawers: Map<string, ReactElement>;
  /** The search's session rows, as the last render of the list made them. */
  searchRows: Map<string, ReactElement>;
}

const stop =
  (fn: (e: ReactMouseEvent<HTMLElement>) => void) =>
  (e: ReactMouseEvent<HTMLElement>): void => {
    e.stopPropagation();
    fn(e);
  };
const at = (e: ReactMouseEvent): { x: number; y: number } => ({ x: e.clientX, y: e.clientY });

/** The second line: the numbers, each widening to its word under the pointer, then the tail. */
function Subline({ data }: Readonly<{ data: RowData }>): ReactElement {
  const parts: ReactNode[] = data.stats.map((stat) => (
    <span className="proj-stat" data-stat={stat.key} key={stat.key}>
      <span className="proj-stat-label">{`${stat.label}\u00a0`}</span>
      {stat.value}
    </span>
  ));
  if (data.tail)
    parts.push(
      <span className="proj-stat-tail" key="tail">
        {data.tail}
      </span>,
    );
  const out: ReactNode[] = [];
  parts.forEach((part, i) => {
    if (i)
      out.push(
        <span className="proj-stat-sep" key={`sep${i}`}>
          {' '}
          ·{' '}
        </span>,
      );
    out.push(part);
  });
  return (
    <span className="proj-sub" aria-label={data.subline}>
      {out}
    </span>
  );
}

/** The right of a row: a new session, and what runs in the project. */
function ProjectSide({ data }: Readonly<{ data: RowData }>): ReactElement {
  const bound = data.bound;
  const taskTitle = `${data.taskCount} task${data.taskCount === 1 ? '' : 's'} running`;
  return (
    <span className={'proj-side' + (data.hasStatus ? ' has-status' : '')}>
      <button type="button" className="proj-new" title="New session in the project" aria-label={`New session in ${data.name}`} onClick={bound ? stop((e) => standIn('showNewSessionMenu', listActions.menus.showNewSessionMenu)(E.findTreeProject(bound.id) || bound, null, e.currentTarget)) : undefined}>
        {htmlNodes(PICONS.plus(12))}
      </button>
      <span className="proj-status">
        <span className="proj-task-indicator" role="img" style={data.taskCount ? undefined : { display: 'none' }} title={taskTitle} aria-label={taskTitle}>
          {htmlNodes(PICONS.play(10))}
          <span className="proj-task-running-count">{data.taskCount ? String(data.taskCount) : null}</span>
        </span>
        {htmlNodes(data.dotHtml)}
        {data.runningCount ? <span className="proj-count">{data.runningCount}</span> : null}
      </span>
    </span>
  );
}

/** The star beside a project's name. */
function ProjectStar({ data }: Readonly<{ data: RowData }>): ReactElement {
  const bound = data.bound;
  const starLabel = data.starred ? 'Unstar project' : 'Star project';
  return (
    <button
      type="button"
      className={'proj-star' + (data.starred ? ' starred' : '')}
      title={starLabel}
      aria-label={`${data.starred ? 'Unstar' : 'Star'} ${data.name}`}
      aria-pressed={data.starred}
      onClick={
        bound
          ? stop(() => {
              void standIn('toggleProjectStar', listActions.rows.toggleProjectStar)(bound);
            })
          : undefined
      }
    >
      {htmlNodes(data.starSvg)}
    </button>
  );
}

/** The classes of a project's row. */
function rowClasses(data: RowData, selected: boolean, marks: string): string {
  return 'proj-row' + (selected ? ' selected' : '') + (data.done ? ' done' : '') + (data.snoozed ? ' snoozed' : '') + (data.expanded ? ' expanded' : '') + (marks ? ' ' + marks : '');
}

/** What a click and a right click on a row do, once it has its project. */
function rowHandlers(bound: RowData['bound']) {
  if (!bound) return {};
  return {
    onClick: () => withReveal('selectProject', standIn('selectProject', listActions.drawers.selectProject))(bound.id),
    onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
      e.preventDefault();
      E.showContextMenu(standIn('projectMenuItems', listActions.menus.projectMenuItems)(bound), at(e));
    },
  };
}

/** While searching, the X that leaves the project out of this search. */
function excludeButton({ searching, bound }: RowData): ReactElement | null {
  if (!searching) return null;
  return (
    <button type="button" className="proj-exclude-btn" title="Leave out of this search" aria-label="Leave out of this search" onClick={bound ? stop(() => E.leaveOutOfSearch({ projectId: bound.id })) : undefined}>
      {htmlNodes(PICONS.x(11))}
    </button>
  );
}

/** A project row: chevron, square, name and star, second line, the + and the status at the right. */
export function ProjectRowView({ data, selected }: Readonly<{ data: RowData; selected: boolean }>): ReactElement {
  const order = useOrderRow(data.ordered ? 'starred' : null, data.id, listActions.order.setStarredOrder);
  const bound = data.bound;
  const toggleLabel = data.expanded ? 'Hide sessions' : 'Show sessions';
  return (
    <div className={rowClasses(data, selected, order.marks)} id={'proj-' + data.id} data-project-id={data.id} title={data.title} {...rowHandlers(bound)} {...order.props}>
      <button type="button" className="proj-expand" aria-expanded={data.expanded} aria-controls={'proj-drawer-' + data.id} aria-label={toggleLabel} title={toggleLabel} onClick={bound ? stop(() => standIn('toggleProjectDrawer', listActions.drawers.toggleProjectDrawer)(bound.id)) : undefined}>
        {htmlNodes(PICONS.chevronRight(11))}
      </button>
      <HtmlElement html={data.markHtml} onClick={bound ? stop(() => E.chooseProjectIcon(E.findTreeProject(bound.id) || bound)) : undefined} />
      <span className="proj-text">
        <span className="proj-name-line">
          <span className="proj-name">{data.name}</span>
          <ProjectStar data={data} />
        </span>
        <Subline data={data} />
      </span>
      <ProjectSide data={data} />
      {excludeButton(data)}
    </div>
  );
}

/**
 * A session listed under its project in the search results: the pane's row, with an X that leaves
 * it out of this search in place of archive.
 */
export function SearchSessionRow({ project, session }: Readonly<{ project: PProject; session: PSession }>): ReactElement {
  const { SessionRow } = E;
  const tree = E.findTreeProject(project.id);
  const found = tree ? E.projectSessionsAll(tree).find((s) => s.sessionId === session.sessionId) : undefined;
  const handlers = found
    ? {
        onClick: () => E.selectSession(found),
        onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
          e.preventDefault();
          e.stopPropagation();
          E.showContextMenu(standIn('sessionMenuItems', listActions.menus.sessionMenuItems)(found), at(e));
        },
      }
    : {};
  return (
    <SessionRow project={project} session={session} className="pane-session proj-search-session" noArchive rowProps={{ id: `proj-search-${project.id}-${session.sessionId}`, 'data-project-id': project.id, ...handlers }}>
      <button type="button" className="pane-row-archive proj-search-exclude" title="Leave out of this search" aria-label="Leave out of this search" onClick={found ? stop(() => E.leaveOutOfSearch({ sessionId: found.sessionId })) : undefined}>
        {htmlNodes(PICONS.x(12))}
      </button>
    </SessionRow>
  );
}

/** A session row of a drawer: in the Pinned group, dragged among the group's rows. */
function PaneRow({ project, session, showTrack, className, orderGroup }: Readonly<{ project: PProject | typeof NO_PROJECT; session: PSession; showTrack: boolean; className: string; orderGroup: string | null }>): ReactElement {
  const { SessionRow } = E;
  const order = useOrderRow(orderGroup, session.sessionId, listActions.order.setPinnedOrder);
  return <SessionRow project={project} session={session} showTrack={showTrack} className={className} extraClass={order.marks || undefined} rowProps={order.props} />;
}

/** The sessions split in one page: `children`, their rows, under a heading that folds them and shows the page. */
function PageSplit({ split, children }: Readonly<{ split: SplitGroup; children: ReactNode }>): ReactElement {
  const folded = splitFolded(split.id);
  const state = folded ? E.groupState(split.sessions) : '';
  const onFold = (): void => {
    foldSplit(split.id, !folded);
    standIn('refreshProjectDrawers', listActions.drawers.refreshProjectDrawers)();
  };
  return (
    <SplitRows
      title={E.sessionTitle(split.head)}
      count={split.sessions.length}
      folded={folded}
      here={split.sessions.some((s) => s.sessionId === E.activeSessionId)}
      dotHtml={state ? E.stateDot(state) : ''}
      onFold={onFold}
      onOpen={() => {
        E.selectSession(splitTarget(split, E.activeSessionId, (id) => E.isSessionRunning(id)));
      }}
    >
      {children}
    </SplitRows>
  );
}

/** The rows of a list of `limit`, `rowOf` a session each: the ones split in one page under their heading. Then "+ N more", when some are left. */
function paneRows(list: { sessions: PSession[]; splits?: SplitGroup[] }, rowOf: (session: PSession) => ReactElement, limit: number, moreOf: (left: number) => ReactElement): ReactNode[] {
  const items = shownItems(list, limit, (s) => E.sessionEventTime(s));
  const rows: ReactNode[] = items.map((item) =>
    'split' in item ? (
      <PageSplit key={`split:${item.split.id}`} split={item.split}>
        {item.split.sessions.map(rowOf)}
      </PageSplit>
    ) : (
      rowOf(item.session)
    ),
  );
  const left = list.sessions.length - items.flatMap(itemSessions).length;
  return left ? [...rows, moreOf(left)] : rows;
}

type PaneGroup = ReturnType<typeof groupSessions>[number];

/** A drawer group's heading: its title, how many sessions, and the + of a track or of the project. */
function groupHead(project: PProject, group: PaneGroup, painter: ReturnType<typeof usePainter>): ReactElement {
  const track = group.track ?? null;
  return (
    <div
      key={`sec:${group.key}`}
      className={'pane-sec' + (group.done ? ' done' : '')}
      style={group.color ? painter.style({ color: group.color }) : undefined}
      onContextMenu={
        group.plus && track
          ? (e) => {
              e.preventDefault();
              E.showContextMenu(standIn('trackMenuItems', listActions.menus.trackMenuItems)(project, track), at(e));
            }
          : undefined
      }
    >
      <span className="pane-sec-title">{group.title}</span>
      <span className="pane-sec-count">{group.sessions.length}</span>
      {group.plus ? <span className="ws-flex"></span> : null}
      {group.plus ? (
        <button
          type="button"
          className="pane-icon-btn pane-sec-plus"
          title={group.track ? `New session in ${group.track.name}` : 'New session in the project'}
          onClick={stop((e) => {
            void E.launchFromTrack(project, track, e.currentTarget);
          })}
        >
          {htmlNodes(PICONS.plus(11))}
        </button>
      ) : null}
    </div>
  );
}

/** A group of a project's drawer: its heading, then its rows, cut at its limit. */
function paneGroup(project: PProject, mode: ReturnType<typeof paneGroupMode>, group: PaneGroup, painter: ReturnType<typeof usePainter>): ReactNode[] {
  const expanded = E.projectsUi.expandedLists;
  const id = `${project.id}:${mode}:${group.key}`;
  const defaultLimit = mode === 'track' ? E.visibleSessionCount : PANE_GROUP_LIMIT;
  const limit = group.unlimited || expanded[id] ? Infinity : defaultLimit;
  const out: ReactNode[] = [groupHead(project, group, painter)];
  if (!group.sessions.length)
    out.push(
      <div key={`none:${group.key}`} className="pane-empty">
        No sessions yet.
      </div>,
    );
  return [
    ...out,
    ...paneRows(
      group,
      (s) => (
        // In Pinned a page's other sessions come with the starred one: only what is starred has a place to drag.
        <PaneRow key={`${group.key}:${s.sessionId}`} project={project} session={s} showTrack={!!group.ordered || mode !== 'track'} className={s.archived ? 'pane-session pane-session--archived' : 'pane-session'} orderGroup={group.ordered && s.starred ? `pinned:${project.id}` : null} />
      ),
      limit,
      (left) => (
        <button
          key={`more:${group.key}`}
          type="button"
          className="pane-more"
          onClick={() => {
            expanded[id] = true;
            standIn('refreshProjectDrawer', listActions.drawers.refreshProjectDrawer)(project.id);
          }}
        >{`+ ${left} ${mode === 'time' ? 'older' : 'more'}`}</button>
      ),
    ),
  ];
}

/**
 * A project's sessions as one list, grouped by time, track or state (the drawer under its row).
 */
export function SessionPaneList({ project }: Readonly<{ project: PProject }>): ReactElement {
  const painter = usePainter();
  const mode = paneGroupMode(project);
  const groups = groupSessions(project, mode);
  const archived = E.archivedSessionsOf(project);
  const { ArchivedSection } = E;
  return (
    <div className="pane-scroll">
      {!groups.length ? (
        <div className="pane-empty">
          <span>No sessions yet.</span>
        </div>
      ) : null}
      {groups.map((group) => paneGroup(project, mode, group, painter))}
      {archived.length ? <ArchivedSection project={project} sessions={archived} sectionKey={`pane:${project.id}`} options={{ showTrack: mode !== 'track', rowClass: 'pane-session pane-session--archived' }} /> : null}
    </div>
  );
}

/** A folder's heading in the "No project" drawer: clicked, it opens or closes. */
function folderHead(folder: ReturnType<typeof sessionsWithoutProject>[number]['folder'], count: number, open: boolean): ReactElement {
  const isLater = folder === LATER_FOLDER;
  return (
    <div
      key={`head:${folder.projectPath}`}
      className={'pane-sec pane-sec--folder' + (open ? ' open' : '')}
      title={isLater ? 'Set aside until later' : folder.projectPath}
      onClick={() => {
        E.projectsUi.otherFolders[folder.projectPath] = !open;
        standIn('refreshProjectDrawers', listActions.drawers.refreshProjectDrawers)();
      }}
    >
      {htmlNodes(PICONS.chevronRight(9))}
      <span className="pane-sec-title">{isLater ? 'Later' : shortProjectPath(folder.projectPath)}</span>
      <span className="pane-sec-count">{count}</span>
      <span className="ws-flex"></span>
      {isLater ? null : (
        <button type="button" className="pane-icon-btn pane-sec-plus" title="New session in this folder" aria-label="New session in this folder" onClick={stop((e) => E.showNewSessionPopover(folder, e.currentTarget))}>
          {htmlNodes(PICONS.plus(11))}
        </button>
      )}
    </div>
  );
}

/** The "No project" drawer: the sessions no project claims, by folder. */
export function OtherSessionsList(): ReactElement {
  const searching = E.searchMatchIds !== null;
  const { SessionRow } = E;
  return (
    <div className="pane-scroll">
      {sessionsWithoutProject().map((group) => {
        const { folder, sessions } = group;
        const open = otherFolderOpen(folder, sessions);
        const key = `other:${folder.projectPath}`;
        const out: ReactNode[] = [folderHead(folder, sessions.length, open)];
        if (!open) return out;
        const limit = searching || E.projectsUi.expandedLists[key] ? Infinity : E.visibleSessionCount;
        return [
          ...out,
          ...paneRows(
            group,
            (s) => <SessionRow key={`${folder.projectPath}:${s.sessionId}`} project={NO_PROJECT} session={s} showTrack={false} className={s.archived ? 'pane-session pane-session--archived' : 'pane-session'} />,
            limit,
            (left) => (
              <button
                key={`more:${folder.projectPath}`}
                type="button"
                className="pane-more"
                onClick={() => {
                  E.projectsUi.expandedLists[key] = true;
                  standIn('refreshProjectDrawers', listActions.drawers.refreshProjectDrawers)();
                }}
              >{`+ ${left} older`}</button>
            ),
          ),
        ];
      })}
    </div>
  );
}

function Section({ entry }: Readonly<{ entry: Extract<ListEntry, { kind: 'section' }> }>): ReactElement {
  if (!entry.toggle)
    return (
      <div className={entry.className} id={entry.id}>
        {entry.text}
      </div>
    );
  const onClick = (): void => {
    if (entry.other) {
      standIn('toggleOtherSessions', listActions.drawers.toggleOtherSessions)();
      return;
    }
    if (entry.id === 'proj-sec-done') E.projectsUi.doneOpen = !E.projectsUi.doneOpen;
    else E.projectsUi.snoozedOpen = !E.projectsUi.snoozedOpen;
    standIn('renderProjectList', listActions.list.renderProjectList)();
  };
  const other = entry.other ? { title: 'Sessions that belong to no project, by folder', role: 'button', 'aria-expanded': !!entry.open } : {};
  return (
    <div className={entry.className} id={entry.id} {...other} onClick={onClick}>
      {htmlNodes(PICONS.chevronRight(9))}
      <span>{entry.text}</span>
    </div>
  );
}

/** A drawer of the list, as its last refresh made its content: a project's, or the "No project" one. */
function drawerElement(entry: Extract<ListEntry, { kind: 'drawer' | 'other-drawer' }>, drawers: ListModel['drawers']): ReactElement {
  if (entry.kind === 'other-drawer') {
    return (
      <div key="proj-drawer-other" className="proj-drawer proj-drawer--other" id="proj-drawer-other">
        {drawers.get('other') ?? null}
      </div>
    );
  }
  return (
    <div key={'proj-drawer-' + entry.id} className="proj-drawer" id={'proj-drawer-' + entry.id} data-project-id={entry.id}>
      {drawers.get(entry.id) ?? null}
    </div>
  );
}

/** The whole list, as renderProjectList and the refreshes left it. */
export function ProjectList({ model }: Readonly<{ model: ListModel }>): ReactElement {
  const selectedId = E.projectsUi.selectedProjectId;
  return (
    <>
      {model.entries.map((entry) => {
        switch (entry.kind) {
          case 'toolbar':
            return (
              <div key="proj-toolbar" className="proj-toolbar" id="proj-toolbar">
                <button type="button" className="proj-new-btn" id="proj-new-btn" onClick={() => E.showNewProjectDialog()}>
                  {htmlNodes(PICONS.plus(12))}
                  <span>New project</span>
                </button>
              </div>
            );
          case 'empty':
            return (
              <div key="projects-empty" className="projects-empty" id="projects-empty">
                <div className="projects-empty-text">{entry.text}</div>
              </div>
            );
          case 'section':
            return <Section key={entry.id} entry={entry} />;
          case 'row': {
            const data = present(model.rows.get(entry.id), 'row data');
            return <ProjectRowView key={'proj-' + entry.id} data={data} selected={entry.id === selectedId} />;
          }
          case 'drawer':
          case 'other-drawer':
            return drawerElement(entry, model.drawers);
          case 'search':
            return model.searchRows.get(entry.key) ?? null;
          default:
            return null;
        }
      })}
    </>
  );
}
