// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the side bar: Axiboard itself, what waits for the user, each project with its sessions in their groups, and
// the sessions of no project under their folders.
import { unreadText } from '@axiboard/shared/notifications-model';
import { compareByRank } from '@axiboard/shared/pinned-order';
import { truncateRenderItems } from '@axiboard/shared/session-cards-order';
import { launchIndex } from '@axiboard/shared/session-launches';
import { projectOf } from '@axiboard/shared/session-places';
import { cliLabel, sessionTitle, shortProjectPath, shownState, type Session, type ShownState } from '@axiboard/shared/session-rows';
import { quietShort } from '@axiboard/shared/session-quiet-text';
import type { Project } from '@axiboard/shared/remote/dto';
import { awaitedWords, isAwaitingNow } from './awaited';
import type { ViewTarget } from './contract';
import type { LiveSessions } from './live-sessions';
import { modifiedOf, rowGroups, type GroupFacts } from './sidebar-groups';
import { marksOf, PLAIN_VIEW, type RowMarks, type SidebarView } from './sidebar-marks';
import type { Tone } from './tone';

export interface SidebarRow extends RowMarks {
  readonly key: string;
  readonly title: string;
  readonly detail?: string | undefined;
  /** The first words of a detail that says a state, never cut: 'Awaiting', 'Background', '2 background'. */
  readonly whole?: string | undefined;
  /** The detail only names the CLI: the first to go where a row is narrow. */
  readonly bare?: boolean | undefined;
  /** "12 msgs", said where a row is wide. */
  readonly messages?: string | undefined;
  readonly mark?: string | undefined;
  readonly tone?: Tone | undefined;
  readonly indent: number;
  readonly target: ViewTarget;
  /** The view it opens, when it is not the one of its scope. */
  readonly viewId?: string | undefined;
  /** The heading of a group: the cursor passes over it. */
  readonly heading?: boolean | undefined;
  /** The second line of the row over it: a heading too, but a click on it leads where that one does. */
  readonly below?: boolean | undefined;
  /** Said after the title of a second line, only where both fit. */
  readonly more?: string | undefined;
  /** What the '/' filter reads in place of the row's own words: the two lines of a row have the same, and stay together. */
  readonly search?: string | undefined;
  /** What left and right fold: a project's id, 'others', a folder's key. */
  readonly fold?: string | undefined;
  readonly folded?: boolean | undefined;
  /** Enter folds it, or shows what is older, instead of going somewhere. */
  readonly enter?: 'fold' | 'older' | undefined;
  /** The head whose older sessions "+ N older" shows. */
  readonly head?: string | undefined;
  /** One of the pinned of its project, which shift and an arrow move. */
  readonly pinned?: boolean | undefined;
  /** The picture of the project a row names, drawn where the terminal draws pictures. */
  readonly picture?: Pick<Project, 'id' | 'icon'> | undefined;
}

/**
 * A session's state in one character, each its own shape: the colour only adds to it. The side bar, the Sessions list and
 * the projects all read it here, so that a sign means one thing wherever it is.
 */
export const STATE_MARKS: Readonly<Record<ShownState, { mark: string; tone: Tone; words: string }>> = {
  attention: { mark: '!', tone: 'warning', words: 'waiting for you' },
  busy: { mark: '●', tone: 'ok', words: 'working' },
  subagent: { mark: '◐', tone: 'ok', words: 'a subagent is working' },
  // Its turn is over, and it goes on by itself: nothing is asked of the user.
  awaiting: { mark: '◌', tone: 'info', words: 'awaiting' },
  unread: { mark: '◆', tone: 'info', words: 'finished, not read' },
  running: { mark: '○', tone: 'ok', words: 'running' },
  idle: { mark: '·', tone: 'muted', words: '' },
};

export const stateOfSession = (session: Session, data: Pick<LiveSessions, 'live' | 'notices'>): ShownState => shownState(session.sessionId, data.live[session.sessionId], data.notices);

/** A session whose program runs. */
export function isOpen(data: Pick<LiveSessions, 'live'>, sessionId: string): boolean {
  const state = data.live[sessionId];
  return !!state && !state.exited;
}

/** Rows that must stay listed: the cursor's and the one of the place on screen. */
export type Kept = ReadonlySet<string>;

/** That it went quiet, as on the desktop's row, or what it goes on with after its turn; none where nothing is told. */
function newsOf(session: Session, data: LiveSessions): Pick<SidebarRow, 'detail' | 'whole'> | undefined {
  const quiet = data.live[session.sessionId]?.quiet;
  if (quiet) return { detail: quietShort(quiet, Date.now()) };
  const detail = awaitedWords(session.sessionId, data, Date.now());
  if (detail === undefined) return undefined;
  return { detail, whole: isAwaitingNow(session.sessionId, data) ? 'Awaiting' : detail.split(' task', 1).join('') };
}

const runsIt = (session: Session): string => (session.agentName ? `◇ ${session.agentName}` : cliLabel(session));

/** What the rows are made of, beside the sessions of the group. */
interface Facts {
  readonly data: LiveSessions;
  readonly kept: Kept;
  readonly view: SidebarView;
  /** The group's project; none for the sessions of no project. */
  readonly project: Project | undefined;
  /** Every listed session by its id: who started whom. */
  readonly launches: ReturnType<typeof launchIndex>;
}

/** What the rows under a head go by. */
interface Head {
  /** The key of the head's row. */
  readonly key: string;
  /** What left and right fold from a row under it. */
  readonly fold: string;
  readonly target: ViewTarget;
}

/** The marks beside the name, from what is known of the session. */
function rowMarks(session: Session, { data, view, project, launches }: Facts): RowMarks {
  const id = session.sessionId;
  // The context is of a program that runs: an ended one has none to show.
  const context = isOpen(data, id) ? data.live[id]?.context : undefined;
  return marksOf(session, { context, root: project?.root, branches: view.branches, launches, pulls: view.pulls[id] ?? [], conflicted: !!view.conflicts[id]?.length, continued: view.continued.has(id) });
}

function sessionRow(session: Session, head: Head, facts: Facts): SidebarRow {
  const { data, view, project } = facts;
  const id = session.sessionId;
  const state = STATE_MARKS[stateOfSession(session, data)];
  const count = view.messages ? (session.messageCount ?? 0) : 0;
  const counted = count === 1 ? '1 msg' : `${count} msgs`;
  const messages = count ? counted : undefined;
  const news = newsOf(session, data);
  return {
    key: `session:${id}`,
    title: sessionTitle(session),
    detail: news?.detail ?? runsIt(session),
    whole: news?.whole,
    bare: !session.agentName && news === undefined,
    messages,
    mark: state.mark,
    tone: state.tone,
    indent: 2,
    fold: head.fold,
    ...rowMarks(session, facts),
    target: { sessionId: id, folder: session.projectPath, ...(project ? { projectId: project.id } : {}) },
  };
}

const DAY_MS = 86_400_000;

/** The latest used first; those with no date, which are new, stay as they came, first. */
const newestFirst = (sessions: readonly Session[], now = Date.now()): Session[] => sessions.toSorted((a, b) => modifiedOf(b, now) - modifiedOf(a, now));

const byPinRank = compareByRank(
  (session: Session) => session.pinRank,
  (a, b) => modifiedOf(b, 0) - modifiedOf(a, 0),
);

/**
 * Those open or unread always show, the others fill "Max Visible Sessions" and must be newer than "Session Max Age"; the
 * rest wait behind "+ N older". Where nothing is that new, the latest ones show all the same, as many as the setting
 * says: never every one. The one the cursor is on shows beside them: what the others show does not change as it moves.
 */
function cut(sessions: readonly Session[], { data, kept, view }: Facts): { shown: Session[]; older: Session[] } {
  const now = Date.now();
  if (view.all) return { shown: newestFirst(sessions, now), older: [] };
  const items = newestFirst(sessions, now).map((session) => ({ sortTime: modifiedOf(session, now), pinned: false, running: stateOfSession(session, data) !== 'idle', element: { id: session.sessionId }, session }));
  const since = now - view.limits.maxAgeDays * DAY_MS;
  const recent = items.some((item) => item.running || item.sortTime >= since);
  const limits = recent ? view.limits : { ...view.limits, maxAgeDays: Number.POSITIVE_INFINITY };
  const { visible, older } = truncateRenderItems(items, { showAll: false, now, ...limits });
  const stays = ({ element }: { element: { id: string } }): boolean => kept.has(`session:${element.id}`);
  return { shown: [...visible, ...older.filter(stays)].map((item) => item.session), older: older.filter((item) => !stays(item)).map((item) => item.session) };
}

const heading = (head: Head, key: string, title: string): SidebarRow => ({ key: `head:${head.key}:${key}`, title, tone: 'muted', indent: 1, heading: true, fold: head.fold, target: head.target });

const groupFacts = ({ data, view, launches }: Facts, { tracks }: Project): GroupFacts => ({ stateOf: (session) => stateOfSession(session, data), isOpen: (session) => isOpen(data, session.sessionId), pulls: view.pulls, launches, tracks });

/**
 * The rows of some sessions: under their groups' headings in a project, plain under a folder. `part` tells the headings
 * of the older ones from those over them, which have the same groups.
 */
function grouped(sessions: readonly Session[], head: Head, facts: Facts, part = ''): SidebarRow[] {
  const row = (session: Session): SidebarRow => sessionRow(session, head, facts);
  const { project } = facts;
  if (!project) return sessions.map(row);
  return rowGroups(sessions, facts.view.group, groupFacts(facts, project)).flatMap((group) => [heading(head, `${part}${group.key}`, group.title), ...group.sessions.map(row)]);
}

/** "+ N older", and once pressed the older ones under it. */
function olderRows(older: readonly Session[], head: Head, facts: Facts): SidebarRow[] {
  if (!older.length) return [];
  const open = facts.view.older.has(head.key);
  const ids = older.filter((session) => !session.archived).map((session) => session.sessionId);
  const title = open ? '- hide older' : `+ ${older.length} older`;
  const row: SidebarRow = { key: `older:${head.key}`, title, tone: 'muted', indent: 2, fold: head.fold, enter: 'older', head: head.key, target: { ...head.target, focusOn: { older: ids.join('\n') } } };
  return open ? [row, ...grouped(older, head, facts, 'older:')] : [row];
}

/** A project's pinned sessions come first, under their own heading. */
function pinnedRows(pinned: readonly Session[], head: Head, facts: Facts): SidebarRow[] {
  const rows = pinned.map((session): SidebarRow => ({ ...sessionRow(session, head, facts), pinned: true }));
  return facts.project && rows.length ? [heading(head, 'pinned', 'Pinned'), ...rows] : rows;
}

/** Those set aside until later, after the others. */
function laterRows(aside: readonly Session[], head: Head, facts: Facts): SidebarRow[] {
  if (!aside.length) return [];
  const later: SidebarRow = { key: `later:${head.key}`, title: `Later (${aside.length})`, tone: 'muted', indent: 2, fold: head.fold, target: head.target };
  return [later, ...facts.view.order(aside).map((session) => sessionRow(session, head, facts))];
}

/** The rows under a head: the pinned ones, then the others in their groups, "+ N older", and those set aside. */
function groupRows(sessions: readonly Session[], head: Head, facts: Facts): SidebarRow[] {
  const { view } = facts;
  const aside = sessions.filter((session) => view.later.has(session.sessionId));
  const rest = sessions.filter((session) => !view.later.has(session.sessionId));
  const pinned = rest.filter((session) => session.starred).toSorted(byPinRank);
  const { shown, older } = cut(
    rest.filter((session) => !session.starred),
    facts,
  );
  return [...pinnedRows(pinned, head, facts), ...grouped(view.order(shown), head, facts), ...olderRows(view.order(older), head, facts), ...laterRows(aside, head, facts)];
}

/** "1 waiting ▶2 ⚙1 ◷1": how many wait for the user, how many run, the tasks running, and the scheduled tasks. */
function countsOf(sessions: readonly Session[], data: LiveSessions, { schedules, tasks = 0 }: { schedules: number; tasks?: number | undefined }): { waiting: number; text: string | undefined } {
  const waiting = sessions.filter((session) => stateOfSession(session, data) === 'attention').length;
  const running = sessions.filter((session) => isOpen(data, session.sessionId)).length;
  const text = [waiting ? `${waiting} waiting` : '', running ? `▶${running}` : '', tasks ? `⚙${tasks}` : '', schedules ? `◷${schedules}` : ''].filter(Boolean).join(' ');
  return { waiting, text: text || undefined };
}

const foldMark = (folded: boolean): string => (folded ? '▹' : '▸');

function projectRows(project: Project, sessions: readonly Session[], facts: Facts): SidebarRow[] {
  const { waiting, text } = countsOf(sessions, facts.data, { schedules: project.schedules.filter((schedule) => schedule.enabled).length, tasks: facts.view.tasks.get(project.id) });
  const folded = !facts.view.all && facts.view.folded.has(project.id);
  const target = { projectId: project.id, folder: project.root };
  const picture = project.icon ? { picture: { id: project.id, icon: project.icon } } : {};
  const head: SidebarRow = { key: `project:${project.id}`, title: project.name, detail: text, mark: foldMark(folded), tone: waiting ? 'warning' : 'accent', indent: 0, fold: project.id, folded, target, ...picture };
  return folded ? [head] : [head, ...groupRows(sessions, { key: head.key, fold: project.id, target }, facts)];
}

/** A folder is folded when the user folded it, or, until opened, when nothing runs in it and it was not used lately. */
function isFolderFolded(key: string, sessions: readonly Session[], { data, view }: Facts): boolean {
  if (view.all) return false;
  if (view.folded.has(key)) return true;
  if (view.folded.has(`+${key}`)) return false;
  const since = Date.now() - view.limits.maxAgeDays * DAY_MS;
  return !sessions.some((session) => isOpen(data, session.sessionId) || modifiedOf(session) >= since);
}

/** The sessions of no project in one folder, those set aside apart, under its name. */
function folderRows(path: string, sessions: readonly Session[], facts: Facts): SidebarRow[] {
  const key = `folder:${path}`;
  const { waiting, text } = countsOf(sessions, facts.data, { schedules: facts.view.schedules.get(path) ?? 0 });
  const folded = isFolderFolded(key, sessions, facts);
  const target = { folder: path };
  const head: SidebarRow = { key, title: shortProjectPath(path), detail: text, mark: foldMark(folded), tone: waiting ? 'warning' : 'muted', indent: 1, fold: key, folded, enter: 'fold', target };
  return folded ? [head] : [head, ...groupRows(sessions, { key, fold: key, target }, facts)];
}

/** "Other sessions": their folders, the latest used first, and those set aside after them all. */
function otherRows(sessions: readonly Session[], facts: Facts): SidebarRow[] {
  if (!sessions.length) return [];
  const folded = !facts.view.all && facts.view.folded.has('others');
  const head: SidebarRow = { key: 'others', title: 'Other sessions', mark: foldMark(folded), tone: 'muted', indent: 0, fold: 'others', folded, enter: 'fold', target: {} };
  if (folded) return [head];
  const newest = newestFirst(sessions);
  const listed = newest.filter((session) => !facts.view.later.has(session.sessionId));
  const folders = [...new Set(listed.map((session) => session.projectPath))];
  const rows = folders.flatMap((path) =>
    folderRows(
      path,
      listed.filter((session) => session.projectPath === path),
      facts,
    ),
  );
  const aside = newest.filter((session) => facts.view.later.has(session.sessionId));
  return [head, ...rows, ...laterRows(aside, { key: head.key, fold: 'others', target: {} }, facts)];
}

/** Every session once, though get-projects may list it under two folders. */
export function sessionsOf(data: Pick<LiveSessions, 'folders'>): Session[] {
  const byId = new Map(data.folders.flatMap((folder) => folder.sessions).map((session) => [session.sessionId, session]));
  return [...byId.values()];
}

/** Active projects first, starred before the others; a project that is done is not listed. */
export const listedProjects = (projects: readonly Project[]): Project[] => projects.filter((project) => project.status !== 'done').sort((a, b) => Number(!!b.starred) - Number(!!a.starred));

/** The rows over the projects: Axiboard with what runs, what waits, and what was not read. */
function headRows(data: LiveSessions, { view, block }: { view: SidebarView; block: readonly SidebarRow[] }): SidebarRow[] {
  const running = Object.keys(data.live).filter((id) => isOpen(data, id)).length;
  const rows: SidebarRow[] = [{ key: 'app', title: 'Axiboard', detail: running ? `${running} running` : undefined, mark: '≡', tone: 'accent', indent: 0, target: {} }, ...block];
  if (!block.length && data.confirmations.length) {
    rows.push({ key: 'confirmations', title: 'Questions to answer', detail: String(data.confirmations.length), mark: '!', tone: 'warning', indent: 0, target: {}, viewId: 'alerts.questions' });
  }
  if (view.unread) rows.push({ key: 'notifications', title: 'Notifications', detail: `${unreadText(view.unread)} unread`, mark: '◆', tone: 'info', indent: 0, target: {}, viewId: 'alerts.notifications' });
  return rows;
}

/** `block` is "Needs you", on top of all; while it is not known, the questions of Axiboard have a row of their own. */
export function sidebarRows(data: LiveSessions, kept: Kept = new Set(), block: readonly SidebarRow[] = [], view: SidebarView = PLAIN_VIEW): SidebarRow[] {
  const sessions = sessionsOf(data);
  // As the engine files them: where the user put them, else the project whose folder holds them.
  const owners = new Map(sessions.map((session) => [session, projectOf(session, data.projects)?.id]));
  const rows = headRows(data, { view, block });
  const facts = { data, kept, view, launches: launchIndex(data.folders) };
  for (const project of listedProjects(data.projects)) {
    const own = sessions.filter((session) => owners.get(session) === project.id);
    rows.push(...projectRows(project, own, { ...facts, project }));
  }
  const others = sessions.filter((session) => !owners.get(session));
  return [...rows, ...otherRows(others, { ...facts, project: undefined })];
}

/** What the filter leaves: the rows that match, each under its own heads, which the cursor passes over. */
export function foundRows(rows: readonly SidebarRow[], matches: ReadonlySet<SidebarRow>): SidebarRow[] {
  const above: { row: SidebarRow; depth: number }[] = [];
  const found = new Map<string, SidebarRow>();
  for (const row of rows) {
    // "Later (n)" heads those after it in place of the group before it, whatever its indent.
    const depth = row.key.startsWith('later:') ? 1 : row.indent;
    while ((above.at(-1)?.depth ?? -1) >= depth) above.pop();
    if (matches.has(row)) {
      for (const { row: head } of above) if (!found.has(head.key)) found.set(head.key, { ...head, heading: true });
      found.set(row.key, row);
    }
    above.push({ row, depth });
  }
  return [...found.values()];
}

/** The row of the place on screen. */
export function rowOfTarget(target: ViewTarget): string {
  const need = target.focusOn?.['need'];
  if (need) return `need:${need}`;
  if (target.sessionId) return `session:${target.sessionId}`;
  return target.projectId ? `project:${target.projectId}` : 'app';
}
