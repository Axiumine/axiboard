// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notes above the Plan and Todos tabs while the plan moves into Axiboard's database: a plan
// that could not be moved yet (read only, with Retry), a plan.md a session wrote after the move
// (Compare, Use it, Discard), the sessions that still write the old files and should be
// restarted, the Undo of the last deletion, and a short notice (an export). Nothing when there is
// nothing to say, so the tabs look as before.
import type { ReactElement } from 'react';
import { alertOnTarget } from '../../ui/overlay-target';
import { formatDate } from '../../ui/utils';
import { call } from './shell-page';
import { own } from './tabs-calls';
import { lexical } from './tabs-page';
import { undoDelete } from './plan-actions';
import { openPlanText } from './PlanText';
import type { PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';

interface BannerProps {
  project: ShellProject;
  state: PlanTabState;
  /** The tab the banners are on: 'plan' or 'todos'. */
  tab: string;
  redraw(): void;
}

/** A session's title, or "A session" when the page does not know it. */
function writerName(sessionId: string | null): string {
  const session = sessionId ? lexical.sessionMap()?.get(sessionId) : null;
  return session ? call.sessionTitle(session) : 'A session';
}

/** Close button of a banner. */
function Dismiss({ id, onClick }: { id: string; onClick(): void }): ReactElement {
  return <button type="button" className="ws-ghost ws-ghost--sm ws-ghost--muted" id={id} title="Dismiss" onClick={onClick}>×</button>;
}

export function PlanBanners({ project, state, tab, redraw }: BannerProps): ReactElement | null {
  const data = state.data;
  const undo = state.undo && state.undo.tab === tab ? state.undo : null;
  const writers = state.writers || [];
  const failed = data?.store === 'files';
  const straggler = data?.store === 'db' ? data.straggler : null;
  if (!failed && !straggler && !writers.length && !undo && !state.notice) return null;

  const retry = async (): Promise<void> => {
    let result: { ok?: boolean; error?: string } | null | undefined;
    try { result = await window.api.retryPlanMigration(project.id) as typeof result; } catch (err) { result = { error: (err as Error).message }; }
    if (!result?.ok) alertOnTarget(result?.error || 'The plan could not be moved');
    await own.reloadPlanAndRender(project, state);
  };
  const resolve = async (action: 'use' | 'discard'): Promise<void> => {
    let result: { ok?: boolean; error?: string } | null | undefined;
    try { result = await window.api.resolvePlanStraggler(project.id, action) as typeof result; } catch (err) { result = { error: (err as Error).message }; }
    if (!result?.ok) { alertOnTarget(result?.error || 'Could not change the plan'); return; }
    if (state.text) state.text = null;
    if (state.view === 'text') state.view = 'phases';
    await own.reloadPlanAndRender(project, state);
  };

  return (
    <div className="ws-plan-banners">
      {failed ? (
        <div className="ws-plan-banner ws-plan-banner--warn" id="plan-migrate-banner">
          <span className="ws-plan-banner-text">
            {'Axiboard could not move this plan into its database yet, so it shows plan.md, plan-tracker.md and todos.md as they are, read only.'}
            {data?.migrationError ? ` ${data.migrationError}` : ''}
          </span>
          <button type="button" className="ws-ghost ws-ghost--sm" id="plan-migrate-retry" onClick={() => { void retry(); }}>Retry</button>
        </div>
      ) : null}
      {straggler ? (
        <div className="ws-plan-banner" id="plan-straggler-banner">
          <span className="ws-plan-banner-text">{`A session wrote ${straggler.file} after the plan moved into Axiboard (${formatDate(new Date(straggler.at))}).`}</span>
          <button type="button" className="ws-ghost ws-ghost--sm" id="plan-straggler-compare" onClick={() => { void openPlanText(project, state, redraw, { comparing: true }); }}>Compare</button>
          <button type="button" className="ws-ghost ws-ghost--sm" id="plan-straggler-use" onClick={() => { void resolve('use'); }}>Use it</button>
          <button type="button" className="ws-ghost ws-ghost--sm ws-ghost--muted" id="plan-straggler-discard" onClick={() => { void resolve('discard'); }}>Discard</button>
        </div>
      ) : null}
      {writers.length ? (
        <div className="ws-plan-banner" id="plan-writers-banner">
          <span className="ws-plan-banner-text">
            {writers.map(w => `${writerName(w.sessionId)} still writes ${w.file}.`).join(' ')}
            {' Axiboard reads it into the plan; restart the session so it gets the new rules and uses the plan tools.'}
          </span>
          <Dismiss id="plan-writers-close" onClick={() => { state.writers = []; redraw(); }} />
        </div>
      ) : null}
      {undo ? (
        <div className="ws-plan-banner" id="plan-undo-bar">
          <span className="ws-plan-banner-text">{`Deleted "${undo.text}".`}</span>
          <button type="button" className="ws-ghost ws-ghost--sm" id="plan-undo" onClick={() => { void undoDelete(project, state); }}>Undo</button>
          <Dismiss id="plan-undo-close" onClick={() => { state.undo = null; redraw(); }} />
        </div>
      ) : null}
      {state.notice ? (
        <div className="ws-plan-banner" id="plan-notice">
          <span className="ws-plan-banner-text">{state.notice}</span>
          <Dismiss id="plan-notice-close" onClick={() => { state.notice = null; redraw(); }} />
        </div>
      ) : null}
    </div>
  );
}
