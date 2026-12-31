// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notes above the Plan and Todos tabs while the plan moves into Axiboard's database: a plan
// that could not be moved yet (read only, with Retry), the sessions that still write the old files
// and should be restarted, the Undo of the last deletion, and a short notice (an export). Nothing
// when there is nothing to say, so the tabs look as before.
import type { ReactElement } from 'react';
import { alertOnTarget } from '../../ui/overlay-target';
import { call } from './shell-page';
import { own } from './tabs-calls';
import { lexical } from './tabs-page';
import { undoDelete } from './plan-actions';
import type { PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';
import { textIn } from '../../../common/unknown-values';

interface BannerProps {
  project: ShellProject;
  state: PlanTabState;
  /** The tab the banners are on: 'plan' or 'todos'. */
  tab: string;
  redraw: () => void;
}

/** A session's title, or "A session" when the page does not know it. */
function writerName(sessionId: string | null): string {
  const session = sessionId ? lexical.sessionMap()?.get(sessionId) : null;
  return session ? call.sessionTitle(session) : 'A session';
}

/** Close button of a banner. */
function Dismiss({ id, onClick }: Readonly<{ id: string; onClick: () => void }>): ReactElement {
  return (
    <button type="button" className="ws-ghost ws-ghost--sm ws-ghost--muted" id={id} title="Dismiss" onClick={onClick}>
      ×
    </button>
  );
}

/** The plan could not be moved into the database yet: read only, with Retry. */
function MigrationBanner({ project, state, error }: Readonly<{ project: ShellProject; state: PlanTabState; error: string | null | undefined }>): ReactElement {
  const retry = async (): Promise<void> => {
    let result: Awaited<ReturnType<typeof window.api.retryPlanMigration>>;
    try {
      result = await window.api.retryPlanMigration(project.id);
    } catch (err) {
      result = { error: textIn(err) };
    }
    if (!result?.ok) alertOnTarget(result?.error || 'The plan could not be moved');
    await own.reloadPlanAndRender(project, state);
  };
  return (
    <div className="ws-plan-banner ws-plan-banner--warn" id="plan-migrate-banner">
      <span className="ws-plan-banner-text">
        {'Axiboard could not move this plan into its database yet, so it shows plan-tracker.md and todos.md as they are, read only.'}
        {error ? ` ${error}` : ''}
      </span>
      <button
        type="button"
        className="ws-ghost ws-ghost--sm"
        id="plan-migrate-retry"
        onClick={() => {
          void retry();
        }}
      >
        Retry
      </button>
    </div>
  );
}

/** The sessions that still write the old files. */
function WritersBanner({ writers, onDismiss }: Readonly<{ writers: NonNullable<PlanTabState['writers']>; onDismiss: () => void }>): ReactElement {
  return (
    <div className="ws-plan-banner" id="plan-writers-banner">
      <span className="ws-plan-banner-text">
        {writers.map((w) => `${writerName(w.sessionId)} still writes ${w.file}.`).join(' ')}
        {' Axiboard reads it into the plan; restart the session so it gets the new rules and uses the plan tools.'}
      </span>
      <Dismiss id="plan-writers-close" onClick={onDismiss} />
    </div>
  );
}

interface UndoBannerProps {
  project: ShellProject;
  state: PlanTabState;
  text: string;
  onDismiss: () => void;
}

/** The Undo of the last deletion. */
function UndoBanner({ project, state, text, onDismiss }: Readonly<UndoBannerProps>): ReactElement {
  return (
    <div className="ws-plan-banner" id="plan-undo-bar">
      <span className="ws-plan-banner-text">{`Deleted "${text}".`}</span>
      <button
        type="button"
        className="ws-ghost ws-ghost--sm"
        id="plan-undo"
        onClick={() => {
          void undoDelete(project, state);
        }}
      >
        Undo
      </button>
      <Dismiss id="plan-undo-close" onClick={onDismiss} />
    </div>
  );
}

/** The short notice (an export). */
function NoticeBanner({ text, onDismiss }: Readonly<{ text: string; onDismiss: () => void }>): ReactElement {
  return (
    <div className="ws-plan-banner" id="plan-notice">
      <span className="ws-plan-banner-text">{text}</span>
      <Dismiss id="plan-notice-close" onClick={onDismiss} />
    </div>
  );
}

/** The deletion that can be undone on the tab the banners are on, if any. */
const undoOn = (state: PlanTabState, tab: string): NonNullable<PlanTabState['undo']> | null => (state.undo && state.undo.tab === tab ? state.undo : null);

export function PlanBanners({ project, state, tab, redraw }: Readonly<BannerProps>): ReactElement | null {
  const data = state.data;
  const undo = undoOn(state, tab);
  const writers = state.writers || [];
  const failed = data?.store === 'files';
  if (![failed, writers.length, undo, state.notice].some(Boolean)) return null;

  return (
    <div className="ws-plan-banners">
      {failed ? <MigrationBanner project={project} state={state} error={data.migrationError} /> : null}
      {writers.length ? (
        <WritersBanner
          writers={writers}
          onDismiss={() => {
            state.writers = [];
            redraw();
          }}
        />
      ) : null}
      {undo ? (
        <UndoBanner
          project={project}
          state={state}
          text={undo.text}
          onDismiss={() => {
            state.undo = null;
            redraw();
          }}
        />
      ) : null}
      {state.notice ? (
        <NoticeBanner
          text={state.notice}
          onDismiss={() => {
            state.notice = null;
            redraw();
          }}
        />
      ) : null}
    </div>
  );
}
