// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Session Overview (overview.ts) lists and counts: the sessions, their folders and projects, the filters as
// chips, and the page's header drawn from them.
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { paintOverviewHeader, popOutAll } from './overview-header';
import type { OverviewHeaderActions } from './overview-header';
import { OV_WORKTREE_PATH, knownSessions, openTerminals, outer, own, ovState, panel, someHelpers, vars } from './overview-state';
import type { OverviewSession } from './overview-types';
import type { OverviewPrefs } from './session-overview-model';

export function overviewFolderLabel(projectPath: string | null | undefined): string {
  if (!projectPath) return 'No folder';
  const known = someHelpers();
  const rootLabel = typeof known.projectRootLabel === 'function' ? known.projectRootLabel(projectPath) : null; // a page without the project helpers' functions has none
  return outer.sessionFolderLabel(projectPath, rootLabel) || projectPath;
}

/** A session's folder for grouping: a worktree is a group of its own, "folder · worktree name". */
export function overviewFolderOf(session: OverviewSession): { key: string; label: string } {
  const projectPath = session.projectPath || '';
  const worktree = OV_WORKTREE_PATH.exec(projectPath);
  if (worktree) return { key: projectPath, label: `${own.overviewFolderLabel(worktree[1])} · worktree ${worktree[2]}` };
  return { key: projectPath, label: own.overviewFolderLabel(projectPath) };
}

export function overviewProjectOf(session: OverviewSession): { id: string; name: string } | null {
  const known = someHelpers();
  const info = typeof known.projectForSession === 'function' ? known.projectForSession(session) : null;
  return info ? { id: info.project.id, name: info.project.name } : null;
}

/** Every session known, once: the folders' lists, and any open terminal they do not hold yet. */
export function overviewSessions(): OverviewSession[] {
  const seen = new Set<string>();
  const sessions: OverviewSession[] = [];
  // A test's world may hold an entry with no session.
  const add = (session: OverviewSession | null | undefined): void => {
    if (!session?.sessionId || seen.has(session.sessionId)) return;
    seen.add(session.sessionId);
    sessions.push(session);
  };
  for (const session of listedSessions()) add(session);
  for (const [id, entry] of openTerminals()) add(knownSessions().get(id) || entry.session);
  // A project's page: its sessions only.
  const projectId = own.overviewProjectScope();
  return projectId ? sessions.filter((session) => own.overviewProjectOf(session)?.id === projectId) : sessions;
}

// The folders' lists and the project tree, which a test's world may not have.
const cachedFolders = (): { sessions?: OverviewSession[] }[] | undefined => outer.app.cachedAllProjects;
const cachedTree = (): { projects?: { id: string; name: string }[] } | undefined => outer.app.cachedProjectTreeAll;

/** The sessions of the folders' lists. */
const listedSessions = (): OverviewSession[] => (cachedFolders() ?? []).flatMap((folder) => folder.sessions ?? []);

type Filters = OverviewPrefs['filters'];
type Chip = { label: string; clear: Record<string, unknown> };
type Choice = readonly [string, string];

/**
 * The choices as the page on screen applies them: in a project's Cards a folder
 * that is none of the project's (chosen in another one) filters nothing.
 */
export function overviewAppliedPrefs(): OverviewPrefs {
  const prefs = own.ensureOverviewPrefs();
  if (!vars.scope) return prefs;
  const folderKeys = new Set(own.overviewSessions().map((session) => own.overviewFolderOf(session).key));
  return SessionViewModel.scopeView(prefs, { inProject: true, folderKeys });
}

const labelIn = (list: readonly Choice[], value: string): string => (list.find(([key]) => key === value) || [])[1] || value;

function statusChips(f: Filters): Chip[] {
  const chips: Chip[] = [];
  if (f.status !== 'all') chips.push({ label: labelIn(outer.sessionStatusFilters(), f.status), clear: { status: 'all' } });
  if (f.pinned !== 'all') chips.push({ label: labelIn(outer.sessionPinFilters(), f.pinned), clear: { pinned: 'all' } });
  for (const cli of f.clis) {
    chips.push({ label: cliName(cli), clear: { clis: f.clis.filter((c) => c !== cli) } });
  }
  if (f.period !== 'any') chips.push({ label: labelIn(SessionViewModel.PERIODS, f.period), clear: { period: 'any' } });
  return chips;
}

function cliName(cli: string): string {
  const labels: Partial<Record<string, string>> = SessionViewModel.CLI_LABELS;
  return labels[cli] || cli;
}

function placeLabel(place: NonNullable<Filters['place']>): string {
  if (place.kind === 'folder') return own.overviewFolderLabel(place.path);
  return (cachedTree()?.projects || []).find((p) => p.id === place.id)?.name || 'Project';
}

const agentLabel = (id: string): string => own.overviewSessions().find((session) => session.agentId === id)?.agentName || 'Agent';

/** The filters that hide sessions, as chips: a label, and the filter values that take each one off. */
export function overviewFilterChips(): Chip[] {
  const f = own.overviewAppliedPrefs().filters;
  const chips = statusChips(f);
  if (f.place) chips.push({ label: placeLabel(f.place), clear: { place: null } });
  if (f.agent) chips.push({ label: agentLabel(f.agent), clear: { agent: '' } });
  return chips;
}

/** `counts`: the sessions on the page (`total`) and those running (`running`). */
export function drawOverviewHeader(counts: { total: number; running: number }, paged: boolean): void {
  const header = ovState.root?.querySelector<HTMLElement>('.ov-header');
  if (!header) return;
  const plural = counts.total === 1 ? '' : 's';
  paintOverviewHeader(
    header,
    {
      count: `${counts.total} session${plural} · ${counts.running} running`,
      chips: own.overviewFilterChips().map(({ label, clear }) => ({ label, onClear: () => own.setOverviewPrefs({ filters: clear }) })),
      pagerHidden: !paged || ovState.pages <= 1,
      pageLabel: `${ovState.page + 1} / ${ovState.pages}`,
      prevDisabled: ovState.page === 0,
      nextDisabled: ovState.page >= ovState.pages - 1,
      ...hiddenButtons(),
    },
    headerActions,
  );
}

/** Which of the header's New session, pop-out and title are not shown. */
function hiddenButtons(): { newHidden: boolean; popOutHidden: boolean; titleHidden: boolean } {
  return {
    // A project's page has the project header's New session, and the tab's name for a title.
    newHidden: typeof panel().showOverviewNewSession !== 'function' || !!vars.scope,
    popOutHidden: !outer.sessionWindowsHere() || !shownIds().length,
    titleHidden: !!vars.scope,
  };
}

/** The live sessions on screen: the one that fills the page, or the docked ones and the cards of this page. */
function shownIds(): string[] {
  const alone = own.overviewMaximizedId();
  const cards = (ovState.layout?.shown ?? []).flatMap((group) => group.cards.flatMap((card) => card.id ?? []));
  return (alone ? [alone] : [...outer.pruneOverviewDock(), ...cards]).filter((id) => openTerminals().get(id)?.closed === false);
}

/** What the header's buttons do. */
export const headerActions: OverviewHeaderActions = {
  onPrev: () => {
    own.turnOverviewPage(-1);
  },
  onNext: () => {
    own.turnOverviewPage(1);
  },
  onNew: (button) => {
    panel().showOverviewNewSession?.(button);
  },
  onPopOut: () => {
    popOutAll(shownIds(), outer.popOutSession);
  },
};
