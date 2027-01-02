// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sidebar's Plans tab lists, and how: the Group, Filter and Sort
// controls over the plans main.js get-plans returns (plans-source.js links
// each one to the session that wrote it, its folder and its project).
//
//   Group:  no grouping, by project, by folder, by date.
//   Filter: project, folder, date of the last edit, and the session (archived
//           or not, or gone); the four combine.
//   Sort:   last edited, oldest first, created (when the plan's first session
//           started, plans-source.js), title A–Z.
//
// A plan no project claims goes under "No project", one whose session is gone
// under "Unknown folder" as well; both groups come last. The choices are kept
// across restarts in localStorage, like the Sessions and Files tabs' combos.
// No DOM and no Node: the phone app's Plans tab uses it too (@axiboard/shared);
// the window's controller.ts and PlansList.tsx draw the list.

import { textOf } from './text-of';

/** A plan as main.js get-plans returns it (plans-source.js). */
export interface Plan {
  filename: string;
  /** Its folder, for a plan of another Claude account than ~/.claude's. */
  dir?: string;
  title: string;
  modified: string;
  created?: string;
  projectId?: string | null;
  projectName?: string | null;
  projectPath?: string | null;
  sessionId?: string | null;
  archived?: boolean;
}

/** A value and the label it shows. */
export type PlanChoice = readonly [value: string, label: string];

export type PlanListKind = 'group' | 'sort' | 'project' | 'folder' | 'date' | 'session';
export type PlanFilterKind = 'project' | 'folder' | 'date' | 'session';
export type PlanListPrefs = Record<PlanListKind, string>;

/** One group of the list: its key, title, tooltip and plans. */
export interface PlanGroup {
  key: string;
  title: string;
  hint: string;
  plans: Plan[];
}

/** A project or folder the filter menu offers. */
export interface PlanFilterChoice {
  value: string;
  label: string;
  count: number;
}

/** The two lists the filter menu offers. */
export interface PlanFilterChoices {
  projects: PlanFilterChoice[];
  folders: PlanFilterChoice[];
}

/** The part of localStorage the preferences use. */
export interface PlanStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * What tells one plan from another, in the list and in the search index: its file name, with its folder for a plan of
 * another Claude account, where a file of the same name may be.
 */
const planKey = (plan: { filename: string; dir?: string }): string => (plan.dir ? `${plan.dir}/${plan.filename}` : plan.filename);

const PLAN_GROUPS: readonly PlanChoice[] = [
  ['none', 'No groups'],
  ['project', 'By project'],
  ['folder', 'By folder'],
  ['date', 'By date'],
];
const PLAN_SORTS: readonly PlanChoice[] = [
  ['modified', 'Last edited'],
  ['oldest', 'Oldest first'],
  ['created', 'Created'],
  ['title', 'Title A–Z'],
];
const PLAN_DATE_FILTERS: readonly PlanChoice[] = [
  ['all', 'Any time'],
  ['today', 'Today'],
  ['week', 'Last 7 days'],
  ['month', 'Last 30 days'],
  ['older', 'Older than 30 days'],
];
const PLAN_SESSION_FILTERS: readonly PlanChoice[] = [
  ['all', 'Any session'],
  ['active', 'Session not archived'],
  ['archived', 'Session archived'],
  ['none', 'No session found'],
];
// The key of a plan no project claims, or with no known folder, in filters and groups.
const PLAN_NONE = '__none__';
const PLAN_LIST_DEFAULTS: PlanListPrefs = { group: 'project', sort: 'modified', project: 'all', folder: 'all', date: 'all', session: 'all' };
const PLAN_LIST_STORAGE_KEYS: Record<PlanListKind, string> = {
  group: 'plans.group',
  sort: 'plans.sort',
  project: 'plans.filter.project',
  folder: 'plans.filter.folder',
  date: 'plans.filter.date',
  session: 'plans.filter.session',
};
const PLAN_FILTER_KINDS: readonly PlanFilterKind[] = ['project', 'folder', 'date', 'session'];
const PLAN_DAY_MS = 86400000;

const DEFAULT_BY_KIND = new Map<string, string>(Object.entries(PLAN_LIST_DEFAULTS));

function planListChoices(kind: string): readonly PlanChoice[] | null {
  const lists: Record<string, readonly PlanChoice[]> = { group: PLAN_GROUPS, sort: PLAN_SORTS, date: PLAN_DATE_FILTERS, session: PLAN_SESSION_FILTERS };
  return lists[kind] || null;
}

/**
 * A saved choice, or the default when it is missing or no longer offered. The
 * project and folder filters take any id or path: whether it still names one
 * of the listed plans is prunePlanFilters' call, once the plans are known.
 */
function validPlanListChoice(kind: PlanListKind, value: unknown): string;
function validPlanListChoice(kind: string, value: unknown): string | undefined;
function validPlanListChoice(kind: string, value: unknown): string | undefined {
  const choices = planListChoices(kind);
  if (choices) return choices.some(([v]) => v === value) ? String(value) : DEFAULT_BY_KIND.get(kind);
  if (kind === 'project' || kind === 'folder') return typeof value === 'string' && value ? value : 'all';
  return undefined;
}

const isListKind = (kind: string): kind is PlanListKind => Object.hasOwn(PLAN_LIST_STORAGE_KEYS, kind);
const STORAGE_ENTRIES = Object.keys(PLAN_LIST_STORAGE_KEYS)
  .filter(isListKind)
  .map((kind): [PlanListKind, string] => [kind, PLAN_LIST_STORAGE_KEYS[kind]]);

/** The six choices as saved in `storage` (localStorage); defaults when it throws or is empty. */
function loadPlanListPrefs(storage: Pick<PlanStorage, 'getItem'>): PlanListPrefs {
  const prefs: PlanListPrefs = { ...PLAN_LIST_DEFAULTS };
  for (const [kind, key] of STORAGE_ENTRIES) {
    let value: string | null = null;
    try {
      value = storage.getItem(key);
    } catch {
      /* no storage: the default */
    }
    prefs[kind] = validPlanListChoice(kind, value);
  }
  return prefs;
}

function savePlanListPrefs(storage: Pick<PlanStorage, 'setItem'>, prefs: Partial<PlanListPrefs> | null | undefined): void {
  try {
    for (const [kind, key] of STORAGE_ENTRIES) {
      storage.setItem(key, validPlanListChoice(kind, prefs && prefs[kind]));
    }
  } catch {
    /* storage full or gone: the choices are not kept */
  }
}

/** How many of the four filters hide some plans. Group and sort never do. */
function activePlanFilterCount(prefs: Partial<PlanListPrefs> | null | undefined): number {
  return PLAN_FILTER_KINDS.filter((kind) => prefs && prefs[kind] && prefs[kind] !== 'all').length;
}

function planProjectKey(plan: Plan | null | undefined): string {
  return (plan && plan.projectId) || PLAN_NONE;
}
function planFolderKey(plan: Plan | null | undefined): string {
  return (plan && plan.projectPath) || PLAN_NONE;
}

/** A folder's last two segments, as the sidebar shows folders (utils.js shortProjectPath). */
function planFolderLabel(folderPath: string | null | undefined): string {
  if (!folderPath || folderPath === PLAN_NONE) return 'Unknown folder';
  return textOf(folderPath).split(/[\\/]/).filter(Boolean).slice(-2).join('/') || textOf(folderPath);
}

function planProjectLabel(plan: Plan | null | undefined): string {
  return (plan && plan.projectId && plan.projectName) || 'No project';
}

/** Milliseconds of a plan's date `field` ('modified' or 'created'), falling back to the last edit. */
function planTime(plan: Plan | null | undefined, field: 'modified' | 'created' = 'modified'): number {
  const t = Date.parse((plan && plan[field]) || (plan && plan.modified) || '');
  return Number.isFinite(t) ? t : 0;
}

function planStartOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function planMatchesDate(time: number, filter: string | undefined, now: number): boolean {
  if (filter === 'today') return time >= planStartOfDay(now);
  if (filter === 'week') return time >= now - 7 * PLAN_DAY_MS;
  if (filter === 'month') return time >= now - 30 * PLAN_DAY_MS;
  if (filter === 'older') return time < now - 30 * PLAN_DAY_MS;
  return true;
}

function planMatchesSession(plan: Plan, filter: string | undefined): boolean {
  if (filter === 'none') return !plan.sessionId;
  if (filter === 'active') return !!plan.sessionId && !plan.archived;
  if (filter === 'archived') return !!plan.sessionId && !!plan.archived;
  return true;
}

/** The plans the four filters let through. The date filter looks at the last edit. */
function filterPlans(plans: readonly Plan[] | null | undefined, prefs?: Partial<PlanListPrefs> | null, now: number = Date.now()): Plan[] {
  const p: Partial<PlanListPrefs> = prefs || PLAN_LIST_DEFAULTS;
  return (plans || []).filter((plan) => (!p.project || p.project === 'all' || planProjectKey(plan) === p.project) && (!p.folder || p.folder === 'all' || planFolderKey(plan) === p.folder) && planMatchesDate(planTime(plan), p.date, now) && planMatchesSession(plan, p.session));
}

function comparePlanTitles(a: unknown, b: unknown): number {
  return textOf(a || '').localeCompare(textOf(b || ''), undefined, { sensitivity: 'base', numeric: true });
}

/** A sorted copy. Ties fall back to the newest edit, then the file name. */
function sortPlans(plans: readonly Plan[] | null | undefined, sort: string = 'modified'): Plan[] {
  const newest = (a: Plan, b: Plan): number => planTime(b) - planTime(a) || comparePlanTitles(a.filename, b.filename);
  const compares: Record<string, (a: Plan, b: Plan) => number> = {
    modified: newest,
    oldest: (a, b) => planTime(a) - planTime(b) || comparePlanTitles(a.filename, b.filename),
    created: (a, b) => planTime(b, 'created') - planTime(a, 'created') || newest(a, b),
    title: (a, b) => comparePlanTitles(a.title, b.title) || newest(a, b),
  };
  return (plans || []).slice().sort(compares[sort] || newest);
}

const PLAN_DATE_BUCKETS: readonly PlanChoice[] = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['week', 'Earlier this week'],
  ['month', 'Earlier this month'],
  ['older', 'Older'],
];

/** The Projects tab's time buckets (projects-view.js timeBucket), without its "Now". */
function planDateBucket(time: number, now: number): string {
  const today = planStartOfDay(now);
  if (time >= today) return 'today';
  if (time >= today - PLAN_DAY_MS) return 'yesterday';
  if (time >= today - 6 * PLAN_DAY_MS) return 'week';
  if (time >= today - 29 * PLAN_DAY_MS) return 'month';
  return 'older';
}

/** The groups of a time, those that hold a plan: newest first, or oldest first when the list is sorted so. */
function dateGroups(plans: Plan[], sort: string, now: number): PlanGroup[] {
  const field = sort === 'created' ? 'created' : 'modified';
  const buckets = sort === 'oldest' ? PLAN_DATE_BUCKETS.slice().reverse() : PLAN_DATE_BUCKETS;
  return buckets.map(([key, title]) => ({ key, title, hint: '', plans: plans.filter((plan) => planDateBucket(planTime(plan, field), now) === key) })).filter((g) => g.plans.length);
}

/** The empty group of a project or of a folder, made for the first of its plans. */
function newGroup(mode: 'project' | 'folder', key: string, plan: Plan): PlanGroup {
  if (mode === 'project') return { key, title: planProjectLabel(plan), hint: '', plans: [] };
  return { key, title: planFolderLabel(key), hint: key === PLAN_NONE ? '' : key, plans: [] };
}

/** The groups by project or by folder, "No project" / "Unknown folder" last. */
function placeGroups(plans: Plan[], mode: 'project' | 'folder', sort: string): PlanGroup[] {
  const keyOf = mode === 'project' ? planProjectKey : planFolderKey;
  const groups = new Map<string, PlanGroup>();
  for (const plan of plans) {
    const key = keyOf(plan);
    const group = groups.get(key) ?? newGroup(mode, key, plan);
    groups.set(key, group);
    group.plans.push(plan);
  }
  const list = [...groups.values()];
  if (sort === 'title') list.sort((a, b) => comparePlanTitles(a.title, b.title));
  const none = list.filter((g) => g.key === PLAN_NONE);
  return [...list.filter((g) => g.key !== PLAN_NONE), ...none];
}

/**
 * The sorted plans in groups: [{ key, title, hint, plans }], in the order the
 * tab shows them. Project and folder groups follow the sort (the group of the
 * first plan first; by name when sorting by title), with "No project" or
 * "Unknown folder" last. Date groups follow time, newest first unless the sort
 * is oldest first, and use the creation date when sorting by it. No grouping
 * gives one group with every plan.
 */
function groupPlans(sortedPlans: readonly Plan[] | null | undefined, mode: string, sort: string = 'modified', now: number = Date.now()): PlanGroup[] {
  const plans: Plan[] = [...(sortedPlans || [])];
  if (mode === 'date') return dateGroups(plans, sort, now);
  if (mode !== 'project' && mode !== 'folder') {
    return plans.length ? [{ key: 'all', title: '', hint: '', plans }] : [];
  }
  return placeGroups(plans, mode, sort);
}

/**
 * The projects and folders the filter menu offers: those of the listed plans,
 * by name, each with its number of plans, "No project" / "Unknown folder" last.
 */
function planFilterChoices(plans: readonly Plan[] | null | undefined): PlanFilterChoices {
  const count = (keyOf: (plan: Plan) => string, labelOf: (plan: Plan, key: string) => string): PlanFilterChoice[] => {
    const byKey = new Map<string, PlanFilterChoice>();
    for (const plan of plans || []) {
      const key = keyOf(plan);
      const entry = byKey.get(key);
      if (entry) entry.count++;
      else byKey.set(key, { value: key, label: labelOf(plan, key), count: 1 });
    }
    const list = [...byKey.values()].sort((a, b) => comparePlanTitles(a.label, b.label));
    return [...list.filter((c) => c.value !== PLAN_NONE), ...list.filter((c) => c.value === PLAN_NONE)];
  };
  return {
    projects: count(planProjectKey, (plan) => planProjectLabel(plan)),
    folders: count(planFolderKey, (_plan, key) => planFolderLabel(key)),
  };
}

/**
 * The choices with a project or folder filter that names none of the listed
 * plans set back to all (the project was removed, the plans are gone), and
 * whether anything changed.
 */
function prunePlanFilters(prefs: PlanListPrefs, choices: PlanFilterChoices | null | undefined): { prefs: PlanListPrefs; changed: boolean } {
  const next = { ...prefs };
  let changed = false;
  const lists: ['project' | 'folder', PlanFilterChoice[] | null | undefined][] = [
    ['project', choices && choices.projects],
    ['folder', choices && choices.folders],
  ];
  for (const [kind, list] of lists) {
    if (next[kind] && next[kind] !== 'all' && !(list || []).some((c) => c.value === next[kind])) {
      next[kind] = 'all';
      changed = true;
    }
  }
  return { prefs: next, changed };
}

/**
 * Where a plan's row says it belongs: its project, or its folder when no
 * project claims it; under project groups, its folder (the group already
 * names the project). Empty when there is nothing to say.
 */
function planPlaceLabel(plan: Plan | null | undefined, group: string): string {
  const folder = plan && plan.projectPath ? planFolderLabel(plan.projectPath) : '';
  if (group === 'project') return folder;
  if (group === 'folder') return plan && plan.projectId ? planProjectLabel(plan) : '';
  return (plan && plan.projectId && plan.projectName) || folder;
}

export {
  planKey,
  PLAN_GROUPS,
  PLAN_SORTS,
  PLAN_DATE_FILTERS,
  PLAN_SESSION_FILTERS,
  PLAN_NONE,
  PLAN_LIST_DEFAULTS,
  PLAN_LIST_STORAGE_KEYS,
  validPlanListChoice,
  loadPlanListPrefs,
  savePlanListPrefs,
  activePlanFilterCount,
  planFolderLabel,
  filterPlans,
  sortPlans,
  planDateBucket,
  groupPlans,
  planFilterChoices,
  prunePlanFilters,
  planPlaceLabel,
};
