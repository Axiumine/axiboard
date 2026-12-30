// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's Find widget and the Repository Settings toggle
// (project-git-graph-view.js, lines 2755-2827): the widget over the table
// ("Find in loaded commits…"), its wiring, stepping through the matches and
// marking them in the rows (the rows' state). The settings drawer itself is
// settings/; the toggle here only opens and closes it. The widget is a React
// component drawn in the tab's live root (paint.tsx), with its own handlers.
import { useMemo } from 'react';
import type { ChangeEvent, InputEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactElement } from 'react';
import type { GgBody, GgProject, GgState } from './types';
import { pageDeps } from './page-deps';
import { gitGraphFindMatches } from './helpers';
import { gitGraphRepoName } from './state';
import { present } from '../../../common/present';
import type { Optional } from '../../../common/maybe';
import { gitGraphOpenDetails } from './details';
import { gitGraphHostStyle, gitGraphNotify, useGgDraw, useGitGraphTopic } from './root';
import { gitGraphFindMarks } from './table';

/** What the widget's controls do; without the tab's draw (static markup), nothing. */
function findWidgetHandlers(ctx: ReturnType<typeof useGgDraw>) {
  const run = ctx ? (input: HTMLInputElement) => gitGraphFindRun(ctx.project, ctx.state, ctx.body, input) : null;
  const onInput = run ? (e: InputEvent<HTMLInputElement>) => run(e.currentTarget) : undefined;
  const onKeyDown = ctx
    ? (e: ReactKeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          gitGraphFindStep(ctx.project, ctx.state, ctx.body, e.shiftKey ? -1 : 1);
        }
      }
    : undefined;
  // The widget's own search box: the checkbox is drawn inside the widget that holds it.
  const findInput = (e: { currentTarget: HTMLElement }) => present(present(e.currentTarget.closest('.gg-find-widget'), 'Find widget').querySelector<HTMLInputElement>('#gg-find-input'), 'search box');
  const onCase =
    run && ctx
      ? (e: ReactMouseEvent<HTMLInputElement> | ChangeEvent<HTMLInputElement>) => {
          ctx.state.findCaseSensitive = e.currentTarget.checked;
          run(findInput(e));
        }
      : undefined;
  const onOpenDetails = ctx
    ? (e: ChangeEvent<HTMLInputElement>) => {
        ctx.state.findAlsoOpenDetails = e.currentTarget.checked;
      }
    : undefined;
  const step = (dir: number) => (ctx ? () => gitGraphFindStep(ctx.project, ctx.state, ctx.body, dir) : undefined);
  const close = ctx
    ? () => {
        ctx.state.findOpen = false;
        pageDeps.gitGraphPaint(ctx.project, ctx.state, ctx.body);
      }
    : undefined;
  return { onInput, onKeyDown, onCase, onOpenDetails, step, close };
}

export function GgFindWidget({ state }: Readonly<{ state: GgState }>): ReactElement | null {
  const ctx = useGgDraw();
  const draw = ctx ? ctx.draw : 0;
  // The count follows each search step (gitGraphApplyFindHighlight) without a draw of the tab.
  useGitGraphTopic(state, 'find');
  // The controls' attributes are what the tab's draw found; typing and ticking change their live state only.
  const drawn = useMemo(
    (): Optional<{ query: string; caseSensitive: boolean; openDetails: boolean }> => ({ query: state.findQuery, caseSensitive: state.findCaseSensitive, openDetails: state.findAlsoOpenDetails }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the draw is what says to read the controls again
    [state, draw],
  );
  if (!state.findOpen) return null;
  const { findMatches, findIndex } = state;
  const { onInput, onKeyDown, onCase, onOpenDetails, step, close } = findWidgetHandlers(ctx);
  return (
    <div className="gg-find-widget">
      <input type="text" id="gg-find-input" placeholder="Find in loaded commits…" defaultValue={drawn.query ?? ''} onInput={onInput} onKeyDown={onKeyDown} />
      <span className="gg-find-count">{findMatches.length ? `${findIndex + 1}/${findMatches.length}` : '0/0'}</span>
      <button type="button" id="gg-find-prev" onClick={step(-1)}>
        ‹
      </button>
      <button type="button" id="gg-find-next" onClick={step(1)}>
        ›
      </button>
      <label className="gg-checkbox">
        <input type="checkbox" id="gg-find-case" defaultChecked={!!drawn.caseSensitive} onChange={onCase} />
        Case
      </label>
      <label className="gg-checkbox">
        <input type="checkbox" id="gg-find-open-details" defaultChecked={!!drawn.openDetails} onChange={onOpenDetails} />
        Also open details
      </label>
      <button type="button" id="gg-find-close" onClick={close}>
        ×
      </button>
    </div>
  );
}

/** A search with what `input` holds: the matches, the first of them current. */
export function gitGraphFindRun(project: GgProject, state: GgState, body: GgBody, input: HTMLInputElement): void {
  state.findMatches = gitGraphFindMatches(state.rows, input.value, state.findCaseSensitive, (path) => gitGraphRepoName(state, path));
  state.findIndex = state.findMatches.length ? 0 : -1;
  state.findQuery = input.value;
  gitGraphApplyFindHighlight(project, state, body);
}

/** After a draw of the tab: the open Find widget has the focus (its listeners are its component's own). */
export function gitGraphFindDrawn(_state: GgState, body: GgBody): void {
  const input = body.querySelector<HTMLInputElement>('#gg-find-input');
  if (input) input.focus();
}

export function gitGraphFindStep(project: GgProject, state: GgState, body: GgBody, dir: number): void {
  if (!state.findMatches.length) return;
  state.findIndex = (state.findIndex + dir + state.findMatches.length) % state.findMatches.length;
  gitGraphApplyFindHighlight(project, state, body);
}

/**
 * Marks the matches in the rows (gg-find-match, the current one also
 * gg-find-current) and brings the current one into view; with "Also open
 * details", opens it. The marks are the rows' state: a draw of the tab (the
 * details opened) starts them again, and the matches after the current one
 * are marked on the rows of that draw, as before.
 */
export function gitGraphApplyFindHighlight(project: GgProject, state: GgState, body: GgBody): void {
  const marks = gitGraphFindMarks(state);
  marks.clear();
  state.findMatches.forEach((rowIndex, i) => {
    const el = body.querySelector(`.gg-tbody [data-row-index="${rowIndex}"]`);
    if (!el) return;
    marks.set(rowIndex, i === state.findIndex ? 'current' : 'match');
    if (i === state.findIndex) {
      gitGraphNotify(state, 'find');
      el.scrollIntoView({ block: 'nearest' });
      if (state.findAlsoOpenDetails) {
        const row = present(state.rows[rowIndex], 'row of the match');
        state.selectedHash = row.hash;
        gitGraphOpenDetails(project, state, body, row);
      }
    }
  });
  // The count and the rows' marks redraw.
  gitGraphNotify(state, 'find');
}

// --- Repository Settings drawer — full drawer content/wiring lives in
// git-graph-settings.js's gitGraphRenderSettingsDrawer; this file only owns
// the open/close toggle, which the drawer's own close button calls back into. ---

export function gitGraphToggleSettings(project: GgProject, state: GgState, body: GgBody): void {
  state.settingsOpen = !state.settingsOpen;
  if (!state.settingsOpen) {
    // As before, a tab without the drawer's element throws here.
    const drawer = present(body.querySelector<HTMLElement>('#gg-settings-drawer'), 'settings drawer');
    gitGraphHostStyle(drawer, { display: 'none' });
    return;
  }
  pageDeps.gitGraphRenderSettingsDrawer(project, state, body);
}
