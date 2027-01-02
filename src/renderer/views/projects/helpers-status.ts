// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects view's status dots: what a session or a group of them is doing, and the dots that show it (helpers.ts puts them together).
import { present } from '../../../common/present';
import { isAwaiting } from '../../state/session-awaiting';
import type { HelpersEnv } from './env';
import { bumpSessionRowStatus, isReactOwned } from './session-row';
import { queryAllInPage } from '../sidebar/owner-document';
import { GROUP_STATE_LABEL, GROUP_STATE_ORDER, PROJECT_DOT_STATES } from './ui-state';
import type { PProject, PSession, ProjectTree } from './types';

interface StatePeers {
  sessionActivity(session: PSession): string;
  groupState(sessions: PSession[]): string;
  projectSessionsAll(project: PProject): PSession[];
  projectTabSession(project: PProject): PSession | null;
}

interface DotPeers {
  selectedProject(): PProject | null;
  findTreeProject(id: string | null | undefined): PProject | null;
  currentProjectTree(): ProjectTree | null | undefined;
  projectDotState(project: PProject): string;
  groupState(sessions: PSession[]): string;
  sessionState(session: PSession): string;
  applyProjectDotState(dot: HTMLElement, state: string): void;
  updateProjectHeaderStatus(project: PProject): void;
  paintPaneStar(pin: HTMLElement, session: PSession): void;
}

/** A ReferenceError for a page global the legacy code read without a guard. */
function must<T>(name: string, value: T | undefined): T {
  if (value === undefined) throw new ReferenceError(`${name} is not defined`);
  return value;
}

/** What one that neither asks nor works is doing. */
function restActivity(id: string, { alive, responseReady }: { alive: boolean; responseReady: ReadonlySet<string> }): string {
  // Its turn is over and it goes on by itself: not finished yet.
  if (alive && isAwaiting(id)) return 'awaiting';
  if (responseReady.has(id)) return 'ready';
  return alive ? 'idle' : '';
}

export function activityHelpers(env: HelpersEnv, h: () => Pick<StatePeers, 'sessionActivity' | 'projectTabSession'>) {
  return {
    // --- Status ---

    sessionState(session: PSession): string {
      const id = session.sessionId;
      if (must('attentionSessions', env.attentionSessions).has(id)) return 'attention';
      if (env.isSessionRunning(id)) return 'running';
      return '';
    },

    /**
     * What a session is doing, for the roll-up dot: 'running' while the CLI is
     * working, 'awaiting' when it waits for something else than the user, 'ready' when it has finished and nobody has looked, 'attention'
     * when it wants an answer, 'idle' for a live session doing none of those.
     */
    sessionActivity(session: PSession): string {
      const id = session.sessionId;
      const alive = env.isSessionRunning(id);
      // Unread is a reminder, so it must not hide live work or a request for input.
      if (must('attentionSessions', env.attentionSessions).has(id)) return 'attention';
      if (alive && must('sessionBusyState', env.sessionBusyState).get(id) === true) return 'running';
      // The main agent waits while a subagent works: work all the same.
      if (alive && env.sessionSubagentState !== undefined && env.sessionSubagentState.get(id) === true) return 'subagent';
      return restActivity(id, { alive, responseReady: must('responseReadySessions', env.responseReadySessions) });
    },

    /** The dot on the Session tab: what the session it shows is doing. */
    sessionTabState(project: PProject): string {
      const session = h().projectTabSession(project);
      return session ? h().sessionActivity(session) : '';
    },
  };
}

export function statusHelpers(env: HelpersEnv, h: () => Pick<StatePeers, 'sessionActivity' | 'groupState' | 'projectSessionsAll'>) {
  return {
    /**
     * The dot on a project row. A project back from snooze shows violet ahead of
     * everything else: opening it clears the marker at once, and the session
     * state shows from then on. The marker comes from the stored wake time, so
     * it survives a restart.
     */
    projectDotState(project: PProject): string {
      if (env.projectWokeAt(project, Date.now())) return 'woke';
      return h().groupState(h().projectSessionsAll(project));
    },

    /** The strongest state among these sessions: needs-you beats working beats unread. */
    groupState(sessions: PSession[]): string {
      let best = '';
      for (const s of sessions) {
        const st = h().sessionActivity(s);
        if (st === 'attention') return 'attention';
        if (st && (!best || GROUP_STATE_ORDER.indexOf(st) < GROUP_STATE_ORDER.indexOf(best))) best = st;
      }
      return best;
    },

    stateDot(state: string, extraClass = ''): string {
      const label = GROUP_STATE_LABEL[state] || '';
      const title = label ? ' title="' + label + '"' : '';
      return `<span class="proj-dot ${state} ${extraClass}"${title}></span>`;
    },

    applyProjectDotState(dot: HTMLElement, state: string): void {
      for (const name of PROJECT_DOT_STATES) dot.classList.toggle(name, state === name);
      if (GROUP_STATE_LABEL[state]) dot.title = GROUP_STATE_LABEL[state];
      else dot.removeAttribute('title');
    },
  };
}

/** Sets the dot of an element's own status, when it has one. */
function applyState(h: () => DotPeers, el: Element, state: string): void {
  const dot = el.querySelector<HTMLElement>(':scope > .proj-dot, :scope > .proj-status > .proj-dot, :scope > .proj-side > .proj-status > .proj-dot, :scope > .tcard-h > .proj-dot');
  if (!dot) return;
  h().applyProjectDotState(dot, state);
}

function updateProjectRows(env: HelpersEnv, h: () => DotPeers): void {
  queryAllInPage<HTMLElement>('.proj-row[data-project-id]').forEach((row) => {
    const rowProject = h().findTreeProject(row.dataset.projectId);
    if (!rowProject) return;
    const state = h().projectDotState(rowProject);
    // A row of the React list takes its dot from the update below (syncProjectSide).
    if (!isReactOwned(row)) applyState(h, row, state);
    env.syncProjectSide(row, rowProject, state);
    env.applyProjectSubline(row, rowProject);
  });
}

function updateTrackCards(h: () => DotPeers): void {
  document.querySelectorAll<HTMLElement>('.tcard[data-track-key]').forEach((el) => {
    const cardProject = h().findTreeProject(el.dataset.projectId);
    if (!cardProject) return;
    const key = el.dataset.trackKey;
    const sessions = key === 'general' ? cardProject.sessions : present(cardProject.tracks, 'tracks').find((t) => t.id === key)?.sessions || [];
    applyState(h, el, h().groupState(sessions));
  });
}

function updateSessionRows(env: HelpersEnv, h: () => DotPeers): void {
  queryAllInPage<HTMLElement>('.pane-session[data-session-id], .tcard-session[data-session-id]').forEach((el) => {
    // A row of a React tree draws its dot and star again itself (bumpSessionRowStatus, below).
    if (isReactOwned(el)) return;
    const session = env.sessionMap.get(String(el.dataset.sessionId));
    // A pin from the phone, or from another row of the same session.
    const pin = el.querySelector<HTMLElement>('.pane-pin');
    if (session && pin && pin.getAttribute('aria-pressed') !== String(!!session.starred)) h().paintPaneStar(pin, session);
    const dot = el.querySelector('.session-status-dot');
    if (!session || !dot) return;
    const state = h().sessionState(session);
    dot.classList.toggle('running', state === 'running');
    dot.classList.toggle('needs-attention', state === 'attention');
  });
}

/** A session that starts needing input wakes its snoozed project; what else follows the sessions draws again. */
function refreshFollowers(env: HelpersEnv, h: () => DotPeers): void {
  // The Time and State groupings move a session between sections when it
  // starts or stops. Drawers whose rows did not change stay as they are.
  env.refreshProjectDrawers();
  // A session that starts needing input wakes its snoozed project, and a
  // snoozed project has no row while the shelf is closed, so the dots cannot
  // carry that change. Compare the snoozed set instead.
  if (env.projectSnoozedKey(h().currentProjectTree()?.projects || []) !== env.projectsUi.snoozedKey) env.renderProjectList();
  // The Sessions tab's "Stop N running" and Add to split follow the sessions (sessions-tab.js).
  if (typeof env.refreshSessionsBar === 'function') env.refreshSessionsBar();
}

/** Roll running / attention up onto every project row, card and session row. `batch` renders the project list once for all its rows (list-render.ts). */
export function dotUpdateHelpers(env: HelpersEnv, h: () => DotPeers, batch: (update: () => void) => void) {
  return {
    /** Roll running / attention up onto every project row, card and session row. */
    updateProjectStatusDots(): void {
      const project = h().selectedProject();
      if (project) h().updateProjectHeaderStatus(project);
      batch(() => updateProjectRows(env, h));
      updateTrackCards(h);
      updateSessionRows(env, h);
      bumpSessionRowStatus();
      refreshFollowers(env, h);
    },
  };
}
