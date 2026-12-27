// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The snapshot and the steps the legacy capture and the React equivalence test
// share, so both take the same pictures of the same interactions.
/// <reference types="node" />

export interface View {
  document: Document;
  fake: { take(): { method: string; args: unknown[] }[] };
  html(selector?: string, opts?: Record<string, unknown>): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, text: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  tick(ms: number): Promise<void>;
}

/** What the legacy code does outside the page's own DOM: the sidebar's tab and a context menu's rows. */
export interface Outside {
  usageTab(): Promise<unknown>;
  menuItem(label: string): Promise<unknown>;
  /** The rows of the open context menu, one line each ('---' for a separator). */
  menu(): Promise<string[]>;
}

/** actDrawEdges draws the graph's lines from a layout jsdom lacks: the svg is left out of the compared HTML. */
export const SKIP_EDGES = { skip: 'svg.act-graph-edges' };

// The tab's shell reads the workflows and the repositories; only the pages' own calls are theirs.
export const OWN_CALLS = /^(getActionsRun|getActionsJob|getActionsStepLog|saveActions\w+|editActions|openFileWindow|writeClipboard|openWebWindow|openExternal)$/;

/** What a golden holds at one moment. */
export function shot(view: View, extra: Record<string, unknown> = {}) {
  const dialog = view.document.querySelector('.gg-dialog-overlay');
  return {
    html: view.html('#act-main', SKIP_EDGES),
    notice: view.html('#act-notice'),
    dialog: dialog ? view.html('.gg-dialog-overlay') : null,
    calls: view.fake.take().filter((call) => OWN_CALLS.test(call.method)),
    ...extra,
  };
}

type Step = (view: View, outside: Outside) => Promise<unknown>;

const click =
  (selector: string): Step =>
  (view) =>
    view.click(selector);

/** A row of the job's "…" menu. */
const jobMenu =
  (label: string): Step =>
  async (view, outside) => {
    await view.click('[data-act="job-more"]');
    await outside.menuItem(label);
  };

const search: Step = async (view) => {
  await view.input('#act-log-search', 'error');
  await view.tick(200);
};

const STEPS: ReadonlyMap<string, Step> = new Map<string, Step>([
  ['graph-toggle', click('[data-act="graph-toggle"]')],
  ['zoom-out', click('[data-act="zoom"][data-by="-1"]')],
  ['artifact-download', click('[data-act="artifact-download"]')],
  ['usage', (_view, outside) => outside.usageTab()],
  ['approve-dialog', click('[data-act="review-deployments"]')],
  ['open-step-1', click('[data-act="step-toggle"][data-step="1"]')],
  ['open-step-2', click('[data-act="step-toggle"][data-step="2"]')],
  ['retry-step-2', click('[data-act="step-log-retry"]')],
  ['timestamps', jobMenu('Show timestamps')],
  ['search', search],
  ['next-hit', (view) => view.keydown('#act-log-search', 'Enter')],
  ['fold-group', click('[data-act="log-group"]')],
  ['collapse-all', jobMenu('Collapse all steps')],
  ['link-copy', click('[data-act="link-copy"]')],
  ['copy-done', (view) => view.tick(1200)],
  ['cancel-dialog', click('[data-act="cancel-run"]')],
  ['dialog-submit', click('.gg-dialog-primary')],
  ['dialog-cancel', click('.gg-dialog-cancel')],
  ['artifact-delete', click('[data-act="artifact-delete"]')],
  ['open-annotation', click('[data-act="open-annotation"]')],
]);

/** Steps that open a menu: the picture holds its rows. */
const MENU_STEPS: ReadonlySet<string> = new Set(['attempt-menu', 'run-more', 'rerun-menu']);

/** The steps a scenario names, after load. */
export async function drive(view: View, steps: string[], outside: Outside) {
  const out: Record<string, unknown> = { loaded: shot(view) };
  for (const step of steps) {
    if (MENU_STEPS.has(step)) {
      await view.click(`[data-act="${step}"]`);
      out[step] = shot(view, { menu: await outside.menu() });
      continue;
    }
    const act = STEPS.get(step);
    if (!act) throw new Error(`unknown step ${step}`);
    await act(view, outside);
    out[step] = shot(view);
  }
  return out;
}
