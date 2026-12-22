// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-view-model.js — how a list of sessions is filtered, sorted and
// grouped: the choices each control offers, their defaults, and what each one
// does. The desktop's Session Overview (every session's page, and a project's
// Cards) is built on it, and its session list uses the same filters.
//
// Pure: no DOM, no storage, no clock. What the app knows about a session (open,
// running, needs input, its folder and project, the time of its last event) is
// passed in as `ctx`.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { NEXT_STEPS, nextStepOf, type SessionPullRequest } from './session-next-step';

type StatusFilter = 'all' | 'running' | 'attention' | 'stopped';
type PinFilter = 'all' | 'pinned' | 'unpinned';
type Period = 'any' | 'today' | 'yesterday' | '3d' | '7d' | '30d';
type Cli = 'claude' | 'codex' | 'opencode' | 'terminal';
type SortBy = 'activity' | 'priority' | 'created' | 'name' | 'status' | 'place';
type SortDir = 'desc' | 'asc';
type GroupBy = 'none' | 'folder' | 'project' | 'cli' | 'kind' | 'status' | 'period' | 'pinned' | 'launcher' | 'next';
type LiveStateKey = 'attention' | 'working' | 'ready' | 'idle' | 'stopped';
type Place = { kind: 'folder'; path: string } | { kind: 'project'; id: string };

type SessionFilters = {
  status: StatusFilter;
  pinned: PinFilter;
  /** The CLIs to show; empty for all. */
  clis: Cli[];
  period: Period;
  place: Place | null;
};

type SessionView = {
  includeClosed: boolean;
  showArchived: boolean;
  filters: SessionFilters;
  sort: { by: SortBy; dir: SortDir };
  group: { by: GroupBy };
};

/** What the model reads of a session. */
type ViewSession = {
  sessionId: string;
  starred?: number | boolean;
  archived?: number | boolean;
  name?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  created?: string | null;
  modified?: string | null;
  runtime?: string | null;
  type?: string;
};

type StatusContext = { isRunning(id: string): boolean; needsInput(id: string): boolean };

type FilterContext<S> = StatusContext & {
  /** The time of the session's last event, in ms. */
  timeOf(session: S): number;
  now: number;
  folderOf(session: S): { key: string; label: string };
  projectOf(session: S): { id: string; name: string } | null;
};

type CardContext<S> = FilterContext<S> & { isBusy(id: string): boolean; isResponseReady(id: string): boolean; inProject?: boolean };

type GroupContext<S> = {
  folderOf(session: S): { key: string; label: string };
  projectOf(session: S): { id: string; name: string } | null;
  launchGroupOf(session: S): { key: string; label: string; last?: boolean };
  /** For "Next step"; left out where they are not known. */
  pullRequestsOf?(id: string): readonly SessionPullRequest[];
  now: number;
};

type ListContext<S> = CardContext<S> & GroupContext<S> & {
  /** Whether the session has a live terminal (running or just exited). */
  isOpen(id: string): boolean;
  /** The search's results; null or left out without a search. */
  searchIds?: Set<string> | null;
};

type SessionCard<S> = {
  id: string;
  session: S;
  state: LiveStateKey;
  sortTime: number;
  pinned: boolean;
  running: boolean;
  placeLabel: string;
};

type SessionGroup<C> = {
  key: string;
  label: string;
  kind: 'folder' | 'project' | 'other' | 'none';
  path?: string;
  projectId?: string;
  last?: boolean;
  cards: C[];
};

type Choices<V> = [V, string][];

const STATUS_FILTERS: Choices<StatusFilter> = [
  ['all', 'All statuses'],
  ['running', 'Running'],
  ['attention', 'Needs input'],
  ['stopped', 'Not running'],
];
const PIN_FILTERS: Choices<PinFilter> = [
  ['all', 'Pinned or not'],
  ['pinned', 'Pinned'],
  ['unpinned', 'Not pinned'],
];
// The period filter.
const PERIODS: Choices<Period> = [
  ['any', 'Any time'],
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['3d', 'Last 3 days'],
  ['7d', 'Last week'],
  ['30d', 'Last month'],
];
const CLIS: Cli[] = ['claude', 'codex', 'opencode', 'terminal'];
const CLI_LABELS: Record<Cli, string> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', terminal: 'Terminal' };
const SORTS: Choices<SortBy> = [
  ['activity', 'Recent activity'],
  ['priority', 'Running & pinned first'],
  ['created', 'Created'],
  ['name', 'Name'],
  ['status', 'Status'],
  ['place', 'Folder or project'],
];
const GROUPS: Choices<GroupBy> = [
  ['none', 'None'],
  ['folder', 'Folder'],
  ['project', 'Project'],
  ['cli', 'CLI'],
  ['kind', 'Kind'],
  ['status', 'Status'],
  ['period', 'Period'],
  ['pinned', 'Pinned'],
  ['launcher', 'Launched by'],
  ['next', 'Next step'],
];
// Groups of these kinds have an order of their own. The exclusive bands of "Group by period":
const PERIOD_BUCKETS: Choices<string> = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['3d', 'Last 3 days'],
  ['7d', 'Last week'],
  ['30d', 'Last month'],
  ['older', 'Older'],
];
const STATUS_BUCKETS: Choices<LiveStateKey> = [
  ['attention', 'Needs input'],
  ['working', 'Working'],
  ['ready', 'Response ready'],
  ['idle', 'Idle'],
  ['stopped', 'Not running'],
];
const PINNED_BUCKETS: Choices<'pinned' | 'others'> = [
  ['pinned', 'Pinned'],
  ['others', 'Others'],
];
// The key of the one group of "Group by none", and of the group of the sessions of no project.
const ALL_KEY = '__all__';
const NO_PROJECT_KEY = '__no-project__';

const DEFAULTS: SessionView = {
  includeClosed: false,
  showArchived: false,
  filters: { status: 'all', pinned: 'all', clis: [], period: 'any', place: null },
  sort: { by: 'activity', dir: 'desc' },
  group: { by: 'none' },
};

function defaults(): SessionView {
  return JSON.parse(JSON.stringify(DEFAULTS));
}

// ---- The choices ----

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';
const isList = (value: unknown): value is unknown[] => Array.isArray(value);

const offers = <V>(list: Choices<V>, value: unknown): value is V => list.some(([v]) => v === value);
/** `value` when `list` ([value, label] pairs) offers it, else `fallback`. */
const choice = <V>(list: Choices<V>, value: unknown, fallback: V): V => (offers(list, value) ? value : fallback);

/** The place filter: a folder (by path), a project (by id), or null for all places. */
function normalizePlace(raw: unknown): Place | null {
  if (!isObject(raw)) return null;
  if (raw.kind === 'folder' && typeof raw.path === 'string' && raw.path) return { kind: 'folder', path: raw.path };
  if (raw.kind === 'project' && typeof raw.id === 'string' && raw.id) return { kind: 'project', id: raw.id };
  return null;
}

/** Saved choices of any age or shape as ones this model can use: what it does not know goes back to the default. */
function normalizeView(raw: unknown): SessionView {
  const r = isObject(raw) ? raw : {};
  const f = isObject(r.filters) ? r.filters : {};
  const so = isObject(r.sort) ? r.sort : {};
  const g = isObject(r.group) ? r.group : {};
  const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);
  return {
    includeClosed: bool(r.includeClosed, DEFAULTS.includeClosed),
    showArchived: bool(r.showArchived, DEFAULTS.showArchived),
    filters: {
      status: choice(STATUS_FILTERS, f.status, DEFAULTS.filters.status),
      pinned: choice(PIN_FILTERS, f.pinned, DEFAULTS.filters.pinned),
      clis: CLIS.filter(cli => isList(f.clis) && f.clis.includes(cli)),
      period: choice(PERIODS, f.period, DEFAULTS.filters.period),
      place: normalizePlace(f.place),
    },
    sort: {
      by: choice(SORTS, so.by, DEFAULTS.sort.by),
      dir: so.dir === 'asc' || so.dir === 'desc' ? so.dir : DEFAULTS.sort.dir,
    },
    group: { by: choice(GROUPS, g.by, DEFAULTS.group.by) },
  };
}

/** The sorts offered. Inside a project every session has that project, so "place" is the folder alone. */
function sortChoices(inProject = false): Choices<SortBy> {
  return inProject ? SORTS.map(([value, label]): [SortBy, string] => [value, value === 'place' ? 'Folder' : label]) : SORTS;
}

/** The groupings offered: inside a project there is nothing to group by project, and "Next step" needs the pull requests. */
function groupChoices(inProject = false, knowsPullRequests = false): Choices<GroupBy> {
  return GROUPS.filter(([value]) => (value !== 'project' || !inProject) && (value !== 'next' || knowsPullRequests));
}

/**
 * The choices as they apply where the list is. Inside a project (`inProject`)
 * there is no project to filter or group by; a folder filter stays, unless
 * the folder is none of the project's (`folderKeys`, a Set; left out, every
 * folder counts), as when it was chosen in another project. Everything else
 * applies everywhere. `view` itself is returned outside a project.
 */
function scopeView<V extends SessionView>(view: V, { inProject = false, folderKeys = null }: { inProject?: boolean; folderKeys?: Set<string> | null } = {}): V {
  if (!inProject) return view;
  const place = view.filters.place;
  const keepPlace = place?.kind === 'folder' && (!folderKeys || folderKeys.has(place.path));
  return {
    ...view,
    filters: { ...view.filters, place: keepPlace ? place : null },
    group: { ...view.group, by: view.group.by === 'project' ? 'none' : view.group.by },
  };
}

/** Whether a status, pinned, CLI, period or place filter is set (and so hides some sessions). Sort and group never do. */
function filtersActive(filters: SessionFilters): boolean {
  return filters.status !== 'all' || filters.pinned !== 'all' || filters.clis.length > 0 || filters.period !== 'any' || !!filters.place;
}

/** Whether closed sessions are listed: when asked for, and always for "Not running", which is made of them. */
function includesClosed(view: SessionView): boolean {
  return view.includeClosed || view.filters.status === 'stopped';
}

/**
 * Whether a session is in the list before the filters: an open one always, a
 * closed one when closed ones are listed (includesClosed), an archived one
 * of those only with "Show archived". A search looks through all of them.
 */
function isListed(session: ViewSession, view: SessionView, { isOpen = false, searching = false }: { isOpen?: boolean; searching?: boolean } = {}): boolean {
  if (isOpen || searching) return true;
  if (!includesClosed(view)) return false;
  return !session.archived || view.showArchived;
}

// ---- Reading a session ----

function cliOf(session: ViewSession): Cli {
  if (session.type === 'terminal') return 'terminal';
  return CLIS.find(cli => cli === session.runtime) ?? 'claude';
}

function titleOf(session: ViewSession): string {
  return session.name || session.aiTitle || session.summary || '';
}

function createdTime(session: ViewSession): number {
  const created = Date.parse(String(session.created));
  return Number.isFinite(created) ? created : Date.parse(String(session.modified)) || 0;
}

/** Running and pinned 3, running 2, pinned 1, the rest 0. */
function priority(pinned: boolean, running: boolean): number {
  return pinned && running ? 3 : running ? 2 : pinned ? 1 : 0;
}

// ---- Periods and live state ----

/** Local midnight `daysBack` days before the one of `now`. */
function midnight(now: number, daysBack: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysBack).getTime();
}

/** The exclusive band a time falls in, from the local midnight of `now`: today from M0, yesterday from M-1, 3d from M-2, 7d from M-6, 30d from M-29. */
function periodOf(time: number, now: number): string {
  if (time >= midnight(now, 0)) return 'today';
  if (time >= midnight(now, 1)) return 'yesterday';
  if (time >= midnight(now, 2)) return '3d';
  if (time >= midnight(now, 6)) return '7d';
  if (time >= midnight(now, 29)) return '30d';
  return 'older';
}

/** The period filter: today and yesterday are their band alone, 3d, 7d and 30d reach back from M-2, M-6 and M-29. */
function passesPeriod(time: number, period: Period, now: number): boolean {
  switch (period) {
    case 'today': case 'yesterday': return periodOf(time, now) === period;
    case '3d': return time >= midnight(now, 2);
    case '7d': return time >= midnight(now, 6);
    case '30d': return time >= midnight(now, 29);
    default: return true;
  }
}

/** A session's state right now: needs input, else working, else response ready, else idle when running, else not running. */
function liveStateOf(id: string, ctx: StatusContext & { isBusy(id: string): boolean; isResponseReady(id: string): boolean }): LiveStateKey {
  if (ctx.needsInput(id)) return 'attention';
  if (ctx.isBusy(id)) return 'working';
  if (ctx.isResponseReady(id)) return 'ready';
  return ctx.isRunning(id) ? 'idle' : 'stopped';
}

// ---- Filters ----

/**
 * The status and pinned filters alone. `ctx` has isRunning(id) and
 * needsInput(id). Running holds the sessions that need input too: they are
 * running as well.
 */
function passesStatusAndPin(session: ViewSession, filters: { status: StatusFilter; pinned: PinFilter }, ctx: StatusContext): boolean {
  if (filters.pinned === 'pinned' && !session.starred) return false;
  if (filters.pinned === 'unpinned' && session.starred) return false;
  if (filters.status === 'running') return ctx.isRunning(session.sessionId);
  if (filters.status === 'attention') return ctx.needsInput(session.sessionId);
  if (filters.status === 'stopped') return !ctx.isRunning(session.sessionId);
  return true;
}

/**
 * Every filter at once. Beside what passesStatusAndPin reads, `ctx` has
 * timeOf(session) and now for the period, folderOf(session) → { key } and
 * projectOf(session) → { id } or null for the place.
 */
function passesFilters<S extends ViewSession>(session: S, filters: SessionFilters, ctx: FilterContext<S>): boolean {
  if (!passesStatusAndPin(session, filters, ctx)) return false;
  const { clis, period, place } = filters;
  if (clis.length > 0 && !clis.includes(cliOf(session))) return false;
  if (period !== 'any' && !passesPeriod(ctx.timeOf(session), period, ctx.now)) return false;
  if (place?.kind === 'folder' && ctx.folderOf(session).key !== place.path) return false;
  return place?.kind !== 'project' || ctx.projectOf(session)?.id === place.id;
}

// ---- Cards and order ----

/**
 * What sorting and grouping read of a session. `ctx` is as in passesFilters,
 * with isBusy(id) and isResponseReady(id); folderOf also gives a `label`,
 * projectOf a `name`. `placeLabel` is what the "place" sort reads: the
 * project's name, else the folder's; inside a project, the folder's.
 */
function sessionCard<S extends ViewSession>(session: S, ctx: CardContext<S>): SessionCard<S> {
  const id = session.sessionId;
  const project = ctx.inProject ? null : ctx.projectOf(session);
  return {
    id,
    session,
    state: liveStateOf(id, ctx),
    sortTime: ctx.timeOf(session),
    pinned: !!session.starred,
    running: ctx.isRunning(id),
    placeLabel: project?.name || ctx.folderOf(session).label || '',
  };
}

type AnyCard = SessionCard<ViewSession>;

const byTime = (a: AnyCard, b: AnyCard): number => b.sortTime - a.sortTime;
const byText = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const statusIndex = (card: AnyCard): number => STATUS_BUCKETS.findIndex(([key]) => key === card.state);

/** Each sort in its own order (`desc`): newest first, A to Z, the order of the status buckets. Ties go by the last event. */
const COMPARATORS: Record<SortBy, (a: AnyCard, b: AnyCard) => number> = {
  activity: byTime,
  priority: (a, b) => priority(b.pinned, b.running) - priority(a.pinned, a.running) || byTime(a, b),
  created: (a, b) => createdTime(b.session) - createdTime(a.session) || byTime(a, b),
  name: (a, b) => byText(titleOf(a.session), titleOf(b.session)) || byTime(a, b),
  status: (a, b) => statusIndex(a) - statusIndex(b) || byTime(a, b),
  place: (a, b) => byText(a.placeLabel || '', b.placeLabel || '') || byTime(a, b),
};

/** A new array of the cards in `sort` order ({ by, dir }); `asc` reverses the order each `by` has by default. */
function sortCards<S extends ViewSession, C extends SessionCard<S>>(cards: readonly C[], sort: SessionView['sort']): C[] {
  const ordered = [...cards].sort(COMPARATORS[sort.by] || byTime);
  return sort.dir === 'asc' ? ordered.reverse() : ordered;
}

// ---- Groups ----

const bucket = (list: Choices<string>, key: string, kind: SessionGroup<never>['kind'] = 'other') => ({ key, label: String(list.find(([k]) => k === key)?.[1]), kind });

/**
 * The group of a card under grouping `by`: { key, label, kind, … }. `ctx` has
 * folderOf, projectOf, now and, for "Launched by", launchGroupOf(session) →
 * { key, label, last? }.
 */
function groupOf<S extends ViewSession>(by: GroupBy, card: SessionCard<S>, ctx: GroupContext<S>): Omit<SessionGroup<never>, 'cards'> {
  const session = card.session;
  switch (by) {
    case 'folder': {
      const folder = ctx.folderOf(session);
      return { key: folder.key, label: folder.label, kind: 'folder', path: folder.key };
    }
    case 'project': {
      const project = ctx.projectOf(session);
      if (!project) return { key: NO_PROJECT_KEY, label: 'No project', kind: 'other' };
      return { key: project.id, label: project.name, kind: 'project', projectId: project.id };
    }
    case 'cli': {
      const cli = cliOf(session);
      return { key: cli, label: CLI_LABELS[cli], kind: 'other' };
    }
    case 'kind':
      return cliOf(session) === 'terminal'
        ? { key: 'terminal', label: 'Terminal', kind: 'other' }
        : { key: 'agent', label: 'Agent', kind: 'other' };
    case 'pinned':
      return bucket(PINNED_BUCKETS, card.pinned ? 'pinned' : 'others');
    case 'status':
      return bucket(STATUS_BUCKETS, card.state);
    case 'next':
      return bucket(NEXT_STEPS, nextStepOf(card.state, ctx.pullRequestsOf?.(card.id) ?? []));
    case 'period':
      return bucket(PERIOD_BUCKETS, periodOf(card.sortTime, ctx.now));
    case 'launcher':
      return { ...ctx.launchGroupOf(session), kind: 'other' };
    default:
      return { key: ALL_KEY, label: '', kind: 'none' };
  }
}

/** The fixed order of a grouping's groups ([key, label] pairs), or null when the cards give it. */
function fixedGroups(by: GroupBy): Choices<string> | null {
  return ({ period: PERIOD_BUCKETS, status: STATUS_BUCKETS, pinned: PINNED_BUCKETS, next: NEXT_STEPS } as Partial<Record<GroupBy, Choices<string>>>)[by] || null;
}

/**
 * Cards already in order, in their groups under `by`: [{ key, label, kind,
 * cards }]. Period, status and pinned groups keep their fixed order; the
 * others come in the order of their first card, except "No project" and "Not
 * started by a session" of Launched by, which stay last.
 */
function groupCards<S extends ViewSession, C extends SessionCard<S>>(cards: readonly C[], by: GroupBy, ctx: GroupContext<S>): SessionGroup<C>[] {
  const byKey = new Map<string, SessionGroup<C>>();
  for (const card of cards) {
    const described = groupOf(by, card, ctx);
    const group = byKey.get(described.key) ?? { ...described, cards: [] };
    byKey.set(described.key, group);
    group.cards.push(card);
  }
  const groups = [...byKey.values()];
  const fixed = fixedGroups(by);
  if (fixed) {
    const rank = (group: SessionGroup<C>): number => fixed.findIndex(([key]) => key === group.key);
    return groups.sort((a, b) => rank(a) - rank(b));
  }
  return lastGroupsLast(groups);
}

/** "No project" and a group marked `last` go to the end, the others keep their order. */
function lastGroupsLast<G extends { key: string; last?: boolean }>(groups: readonly G[]): G[] {
  const isLast = (group: G): boolean => group.key === NO_PROJECT_KEY || !!group.last;
  return [...groups.filter(group => !isLast(group)), ...groups.filter(isLast)];
}

/**
 * The whole of it: the sessions listed and passing the filters, sorted and
 * grouped by `view` as it applies here (scopeView). `ctx` is as for
 * sessionCard and groupOf, with isOpen(id), `inProject` for a project's list
 * (pass that project's sessions only) and `searchIds` (a Set) during a
 * search. Gives { groups, total, running }.
 */
function buildSessionGroups<S extends ViewSession>(
  sessions: readonly S[],
  view: SessionView,
  ctx: ListContext<S>,
): { groups: SessionGroup<SessionCard<S>>[]; total: number; running: number } {
  const inProject = !!ctx.inProject;
  const folderKeys = inProject ? new Set(sessions.map(session => ctx.folderOf(session).key)) : null;
  const applied = scopeView(view, { inProject, folderKeys });
  const cards = sessions
    .filter(session => (!ctx.searchIds || ctx.searchIds.has(session.sessionId))
      && isListed(session, applied, { isOpen: ctx.isOpen(session.sessionId), searching: !!ctx.searchIds })
      && passesFilters(session, applied.filters, ctx))
    .map(session => sessionCard(session, ctx));
  return {
    groups: groupCards(sortCards(cards, applied.sort), applied.group.by, ctx),
    total: cards.length,
    running: cards.filter(card => card.running).length,
  };
}

export type {
  StatusFilter, PinFilter, Period, Cli, SortBy, SortDir, GroupBy, LiveStateKey, Place,
  SessionFilters, SessionView, ViewSession, StatusContext, FilterContext, CardContext, GroupContext, ListContext,
  SessionCard, SessionGroup, Choices,
};

export {
  STATUS_FILTERS,
  PIN_FILTERS,
  PERIODS,
  CLIS,
  CLI_LABELS,
  SORTS,
  GROUPS,
  PERIOD_BUCKETS,
  STATUS_BUCKETS,
  PINNED_BUCKETS,
  ALL_KEY,
  NO_PROJECT_KEY,
  DEFAULTS,
  defaults,
  choice,
  normalizePlace,
  normalizeView,
  sortChoices,
  groupChoices,
  scopeView,
  filtersActive,
  includesClosed,
  isListed,
  cliOf,
  titleOf,
  createdTime,
  priority,
  midnight,
  periodOf,
  passesPeriod,
  liveStateOf,
  passesStatusAndPin,
  passesFilters,
  sessionCard,
  sortCards,
  groupOf,
  fixedGroups,
  groupCards,
  lastGroupsLast,
  buildSessionGroups,
};
