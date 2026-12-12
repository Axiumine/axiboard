// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plans tab (legacy plans-memory-view.js): the Group, Filter and Sort
// controls over the plan list, the list itself (PlansList.tsx), opening a plan
// in the plan viewer, adopting one into a project, and hiding the main area's
// viewers. The page's globals are read when called (page.ts), never at load.
import { planKey } from './plan-key';
import { mountIsland } from '../../app/mount';
import { noteScreen } from '../../app/nav/nav-back';
import { showContextMenu } from '../../ui/context-menu';
import { closeSessionOverview } from '../overview/overview';
import { hideProjectChrome } from '../project-page/routing';
import { selectProject } from '../projects/drawers-render';
import { withReveal } from '../sidebar/reveal';
import { formatDate } from '../../ui/utils';
import { PlansList } from './PlansList';
import type { PlansModel } from './PlansList';
import { page, replaceCachedPlans } from './page';
import type { MenuHandle, PlanProject } from './page';
import {
  PLAN_DATE_FILTERS, PLAN_GROUPS, PLAN_SESSION_FILTERS, PLAN_SORTS,
  activePlanFilterCount, filterPlans, groupPlans, loadPlanListPrefs, planFilterChoices, planPlaceLabel,
  prunePlanFilters, savePlanListPrefs, sortPlans, validPlanListChoice,
} from './plans-list';
import type { Plan, PlanChoice, PlanFilterChoice, PlanListKind, PlanListPrefs } from './plans-list';
import { byIdInPage, queryInPage } from '../sidebar/owner-document';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';

/** A context menu item as showContextMenu takes it (the part used here). */
interface MenuItem {
  label?: string;
  hint?: string;
  icon?: string;
  head?: string;
  sep?: boolean;
  disabled?: boolean;
  submenu?: MenuItem[];
  onClick?: () => void;
}

/** What openPlan reads back. */
interface PlanFile {
  content: string;
  filePath: string;
}

// The plan shown in the viewer (read by nav-back.js through the window accessors install.ts defines).
let currentPlanContent = '';
let currentPlanFilename = '';
let currentPlanFilePath = '';

// The Group, Filter and Sort choices (plans-list.ts), kept across restarts; loaded by initPlans().
let planListPrefs: PlanListPrefs | null = null;
// The plan files the search in the field found, or null without a search.
let plansSearchMatch: Set<string> | null = null;
// Group headers closed by hand, by `<grouping>:<key>`; open by default.
const plansCollapsed = new Map<string, boolean>();
let plansFilterMenuClosedAt = 0;
// The plan marked in the list, and what the list was last drawn from (a mark redraws it as it was).
let markedPlan: string | null = null;
let lastDrawn: { model: PlansModel; mode: string; sort: string; adoptTargets: PlanProject[] } | null = null;

const prefs = (): PlanListPrefs => (planListPrefs ||= loadPlanListPrefs(localStorage));

/** The shown plan, as the window accessors give it. */
export const currentPlan = {
  get filename(): string { return currentPlanFilename; },
  set filename(value: string) { currentPlanFilename = value; },
  get filePath(): string { return currentPlanFilePath; },
  set filePath(value: string) { currentPlanFilePath = value; },
  get content(): string { return currentPlanContent; },
  set content(value: string) { currentPlanContent = value; },
};

// --- Plans ---
/** Load the plans and draw the tab. A new visit starts without a search. */
export async function loadPlans(): Promise<void> {
  plansSearchMatch = null;
  const loaded = (await window.api.getPlans()) as Plan[] | null | undefined;
  replaceCachedPlans(loaded || []);
  // A project or folder filter that names none of the plans any more goes.
  const pruned = prunePlanFilters(prefs(), planFilterChoices(page.cachedPlans()));
  if (pruned.changed) {
    planListPrefs = pruned.prefs;
    savePlanListPrefs(localStorage, planListPrefs);
  }
  syncPlanListControls();
  renderPlans();
}

/** Narrow the list to the plan files a search found (a Set), or show them all again (null). */
export function setPlansSearchMatch(matchIds: Set<string> | null | undefined): void {
  plansSearchMatch = matchIds || null;
  renderPlans();
}

export function setPlanListPref(kind: PlanListKind, value: unknown): void {
  planListPrefs = { ...prefs(), [kind]: validPlanListChoice(kind, value) };
  savePlanListPrefs(localStorage, planListPrefs);
  syncPlanListControls();
  renderPlans();
}

export function clearPlanFilters(): void {
  planListPrefs = { ...prefs(), project: 'all', folder: 'all', date: 'all', session: 'all' };
  savePlanListPrefs(localStorage, planListPrefs);
  syncPlanListControls();
  renderPlans();
}

export function fillPlanSelect(select: HTMLSelectElement | null, choices: readonly PlanChoice[]): void {
  if (!select || select.options.length) return;
  // The options are React: the select has none yet, so it becomes their root.
  mountIsland(select, <>{choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</>, { sync: true });
}

/** What each active filter shows, for the Filter button's tooltip. */
export function planFilterSummary(): string {
  // cachedPlans is the shell's (app/shell/state.ts); the guard covers a read before it is set.
  const choices = planFilterChoices(page.cachedPlans() ?? []);
  const p = prefs();
  const listed = (list: PlanFilterChoice[], value: string): string => (list.find(c => c.value === value) || { label: undefined }).label || value;
  const fixed = (list: readonly PlanChoice[], value: string): string => (list.find(([v]) => v === value) || [])[1] || value;
  const parts: string[] = [];
  if (p.project !== 'all') parts.push(`Project: ${listed(choices.projects, p.project)}`);
  if (p.folder !== 'all') parts.push(`Folder: ${listed(choices.folders, p.folder)}`);
  if (p.date !== 'all') parts.push(fixed(PLAN_DATE_FILTERS, p.date));
  if (p.session !== 'all') parts.push(fixed(PLAN_SESSION_FILTERS, p.session));
  return parts.join(' · ');
}

export function syncPlanListControls(): void {
  const groupSelect = byIdInPage('plans-group-select') as HTMLSelectElement | null;
  const sortSelect = byIdInPage('plans-sort-select') as HTMLSelectElement | null;
  const filterBtn = byIdInPage('plans-filter-btn');
  fillPlanSelect(groupSelect, PLAN_GROUPS);
  fillPlanSelect(sortSelect, PLAN_SORTS);
  if (groupSelect) groupSelect.value = prefs().group;
  if (sortSelect) sortSelect.value = prefs().sort;
  if (!filterBtn) return;
  const active = activePlanFilterCount(prefs());
  filterBtn.textContent = active ? `Filters · ${active}` : 'All plans';
  filterBtn.classList.toggle('is-on', active > 0);
  filterBtn.title = active ? `Filtered by ${planFilterSummary()}` : 'Filter the plans';
}

/** The Filter menu: one submenu per filter, the current choice ticked, counts at the right. */
export function planFilterMenuItems(): MenuItem[] {
  const choices = planFilterChoices(page.cachedPlans());
  const p = prefs();
  const tick = (on: boolean): string => (on ? page.picons().check(13) : '');
  const current = (list: PlanFilterChoice[], value: string): string => (value === 'all' ? '' : (list.find(c => c.value === value) || { label: undefined }).label || '');
  const fixed = (kind: PlanListKind, list: readonly PlanChoice[]): MenuItem[] => list.map(([value, label]) => ({
    label, icon: tick(p[kind] === value), onClick: () => setPlanListPref(kind, value),
  }));
  const listed = (kind: PlanListKind, allLabel: string, list: PlanFilterChoice[]): MenuItem[] => [
    { label: allLabel, icon: tick(p[kind] === 'all'), onClick: () => setPlanListPref(kind, 'all') },
    { sep: true },
    ...list.map(c => ({
      label: c.label, hint: String(c.count), icon: tick(p[kind] === c.value),
      onClick: () => setPlanListPref(kind, c.value),
    })),
  ];
  const fixedHint = (kind: PlanListKind, list: readonly PlanChoice[]): string => (p[kind] === 'all' ? '' : (list.find(([v]) => v === p[kind]) || [])[1] || '');
  return [
    { label: 'Project', hint: current(choices.projects, p.project), submenu: listed('project', 'All projects', choices.projects) },
    { label: 'Folder', hint: current(choices.folders, p.folder), submenu: listed('folder', 'All folders', choices.folders) },
    { label: 'Date', hint: fixedHint('date', PLAN_DATE_FILTERS), submenu: fixed('date', PLAN_DATE_FILTERS) },
    { label: 'Session', hint: fixedHint('session', PLAN_SESSION_FILTERS), submenu: fixed('session', PLAN_SESSION_FILTERS) },
    { sep: true },
    { label: 'Clear filters', disabled: activePlanFilterCount(p) === 0, onClick: clearPlanFilters },
  ];
}

export function showPlanFilterMenu(): void {
  const filterBtn = byIdInPage('plans-filter-btn');
  if (!filterBtn) return;
  const menu = showContextMenu(planFilterMenuItems() as Parameters<typeof showContextMenu>[0], { anchor: filterBtn }) as unknown as MenuHandle;
  filterBtn.setAttribute('aria-expanded', 'true');
  const remove = menu.remove;
  menu.remove = () => {
    filterBtn.setAttribute('aria-expanded', 'false');
    plansFilterMenuClosedAt = Date.now();
    remove();
  };
}

/** The controls' listeners and their first sync: what plans-memory-view.js did when it loaded. Once the page's body is there. */
function bindPlanControls(): void {
  const groupSelect = byIdInPage('plans-group-select') as HTMLSelectElement | null;
  const sortSelect = byIdInPage('plans-sort-select') as HTMLSelectElement | null;
  const filterBtn = byIdInPage('plans-filter-btn');
  if (groupSelect) groupSelect.addEventListener('change', () => setPlanListPref('group', groupSelect.value));
  if (sortSelect) sortSelect.addEventListener('change', () => setPlanListPref('sort', sortSelect.value));
  if (filterBtn) {
    filterBtn.setAttribute('aria-expanded', 'false');
    filterBtn.addEventListener('click', () => {
      // A click on the button while its menu is open closes the menu (on
      // pointerdown, outside it) and must not open it again.
      if (Date.now() - plansFilterMenuClosedAt < 300) return;
      showPlanFilterMenu();
    });
  }
  syncPlanListControls();
}

/**
 * Load the saved choices and bind the controls. The islands bundle runs before
 * the page's body: the controls are bound when the document has been parsed
 * (and the page's classic scripts have run, as plans-memory-view.js's own
 * load-time code did), at once when it already has.
 */
export function initPlans(): void {
  planListPrefs = null;
  plansSearchMatch = null;
  plansCollapsed.clear();
  plansFilterMenuClosedAt = 0;
  markedPlan = null;
  lastDrawn = null;
  currentPlanContent = '';
  currentPlanFilename = '';
  currentPlanFilePath = '';
  prefs();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindPlanControls, { once: true });
  else bindPlanControls();
}

/** The meta line of a plan's row: when it was edited (or created, when sorting by that), and where it belongs. */
function planMeta(plan: Plan, mode: string, sort: string): string {
  const when = sort === 'created' && plan.created
    ? `created ${formatDate(new Date(plan.created))}`
    : formatDate(new Date(plan.modified));
  const place = planPlaceLabel(plan, mode);
  return place ? `${when} · ${place}` : when;
}

/** The active projects a plan can be adopted into: a plan-mode plan can become a project's plan.md. */
function adoptTargets(): PlanProject[] {
  const projects = page.cachedProjectTreeAll()?.projects || [];
  const active = projects.filter(p => p.status === 'active');
  return active.length ? active : [];
}

function draw(): void {
  if (!lastDrawn) return;
  const { model, mode, sort, adoptTargets: targets } = lastDrawn;
  mountIsland(page.el('plans-content'), (
    <PlansList
      model={model}
      active={markedPlan}
      metaOf={plan => planMeta(plan, mode, sort)}
      adoptTargets={targets}
      collapsed={plansCollapsed}
      onOpen={plan => { void openPlan(plan); }}
      onAdopt={(plan, anchor) => showAdoptMenu(plan, targets, anchor)}
      onClearFilters={clearPlanFilters}
    />
  ), { sync: true });
}

/** Draw the tab: the search's plans, through the filters, sorted, in groups. */
export function renderPlans(): void {
  const all = page.cachedPlans() || [];
  const p = prefs();
  // The shown plan is the marked one on a fresh draw.
  markedPlan = currentPlanFilename || null;
  const targets = adoptTargets();
  const empty = (text: string, clearFilters = false): void => {
    lastDrawn = { model: { kind: 'empty', text, clearFilters }, mode: p.group, sort: p.sort, adoptTargets: targets };
    draw();
  };
  if (all.length === 0) return empty('No plans found in ~/.claude/plans/');
  const now = Date.now();
  const searched = plansSearchMatch ? all.filter(plan => plansSearchMatch!.has(planKey(plan))) : all;
  const shown = sortPlans(filterPlans(searched, p, now), p.sort);
  if (shown.length === 0) {
    const filtered = activePlanFilterCount(p) > 0;
    if (filtered) return empty(plansSearchMatch ? 'No plan matches the search and these filters.' : 'No plan matches these filters.', true);
    return empty('No plans match the search.');
  }
  const mode = p.group;
  lastDrawn = { model: { kind: 'list', mode, groups: groupPlans(shown, mode, p.sort, now) }, mode, sort: p.sort, adoptTargets: targets };
  draw();
}

/** Mark the plan with this key (plan-key.ts) in the list, and no other. */
export function markActivePlan(filename: string): void {
  markedPlan = filename;
  draw();
}

function showAdoptMenu(plan: Plan, active: PlanProject[], anchor: HTMLElement): void {
  showContextMenu([{ head: 'Adopt into project' }, ...active.map(p => ({
    label: p.name, onClick: () => { void adoptPlanInto(p, plan); },
  }))] as Parameters<typeof showContextMenu>[0], { anchor });
}

export async function adoptPlanInto(project: PlanProject, plan: Plan): Promise<void> {
  let result = (await (plan.dir ? window.api.adoptPlan(project.id, plan.filename, { dir: plan.dir }) : window.api.adoptPlan(project.id, plan.filename))) as { exists?: boolean; error?: string } | null | undefined;
  if (result?.exists && confirmOnTarget(`${project.name} already has a plan.md with content.\n\nReplace it with "${plan.title}"?`)) {
    result = (await window.api.adoptPlan(project.id, plan.filename, { replace: true, ...(plan.dir ? { dir: plan.dir } : {}) })) as typeof result;
  }
  if (result?.error) { if (!result.exists) alertOnTarget(result.error); return; }
  if (confirmOnTarget(`Adopted into ${project.name} as plan.md.\n\nOpen the project?`)) {
    const tab = queryInPage<HTMLElement>('.sidebar-tab[data-tab="projects"]');
    if (tab && page.activeTab() !== 'projects') tab.click();
    // By name it was the opener the page publishes (views/sidebar/reveal.ts).
    withReveal('selectProject', selectProject)(project.id, { tab: 'plan' });
  }
}

export async function openPlan(plan: Plan): Promise<void> {
  const planPanel = page.planPanel();
  // Unsaved changes in the plan shown: Save, Don't Save or stay on it.
  if (planPanel.filePath && currentPlanFilename !== planKey(plan) && !(await planPanel.confirmLeave())) return;
  // Mark active in sidebar
  markActivePlan(planKey(plan));

  const result = (await (plan.dir ? window.api.readPlan(plan.filename, plan.dir) : window.api.readPlan(plan.filename))) as PlanFile;
  currentPlanContent = result.content;
  currentPlanFilePath = result.filePath;
  currentPlanFilename = planKey(plan);

  // Hide terminal area and placeholder, show plan viewer
  hideProjectChrome();
  page.el('placeholder').style.display = 'none';
  page.el('terminal-area').style.display = 'none';
  page.el('stats-viewer').style.display = 'none';
  page.el('memory-viewer').style.display = 'none';
  page.el('settings-viewer').style.display = 'none';
  page.el('process-viewer').style.display = 'none';
  // The message history sits over this viewer when it stays shown (and takes its Cmd+F).
  page.el('jsonl-viewer').style.display = 'none';
  page.el('plan-viewer').style.display = 'flex';

  planPanel.open(plan.title, currentPlanFilePath, currentPlanContent);
  noteScreen(); // the mouse's back button (nav-back.ts)
}

/** Hide the full-page viewers and bring the terminal area back, leaving any project chrome alone. */
export function hideViewerPanels(): void {
  closeSessionOverview('page');
  page.jsonlSearch()?.close(false);
  page.el('plan-viewer').style.display = 'none';
  page.el('stats-viewer').style.display = 'none';
  page.el('memory-viewer').style.display = 'none';
  page.el('settings-viewer').style.display = 'none';
  page.el('process-viewer').style.display = 'none';
  page.el('jsonl-viewer').style.display = 'none';
  page.el('terminal-area').style.display = '';
}

export function hideAllViewers(): void {
  hideViewerPanels();
  hideProjectChrome();
}

export function hidePlanViewer(): void {
  hideAllViewers();
}
