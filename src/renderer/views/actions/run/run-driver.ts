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
    calls: view.fake.take().filter(call => OWN_CALLS.test(call.method)),
    ...extra,
  };
}

/** The steps a scenario names, after load. */
export async function drive(view: View, steps: string[], outside: Outside) {
  const out: Record<string, unknown> = { loaded: shot(view) };
  for (const step of steps) {
    switch (step) {
      case 'graph-toggle': await view.click('[data-act="graph-toggle"]'); break;
      case 'zoom-out': await view.click('[data-act="zoom"][data-by="-1"]'); break;
      case 'artifact-download': await view.click('[data-act="artifact-download"]'); break;
      case 'usage': await outside.usageTab(); break;
      case 'approve-dialog': await view.click('[data-act="review-deployments"]'); break;
      case 'open-step-1': await view.click('[data-act="step-toggle"][data-step="1"]'); break;
      case 'open-step-2': await view.click('[data-act="step-toggle"][data-step="2"]'); break;
      case 'retry-step-2': await view.click('[data-act="step-log-retry"]'); break;
      case 'timestamps':
        await view.click('[data-act="job-more"]');
        await outside.menuItem('Show timestamps');
        break;
      case 'search':
        await view.input('#act-log-search', 'error');
        await view.tick(200);
        break;
      case 'next-hit': await view.keydown('#act-log-search', 'Enter'); break;
      case 'fold-group': await view.click('[data-act="log-group"]'); break;
      case 'collapse-all':
        await view.click('[data-act="job-more"]');
        await outside.menuItem('Collapse all steps');
        break;
      case 'link-copy': await view.click('[data-act="link-copy"]'); break;
      case 'copy-done': await view.tick(1200); break;
      case 'cancel-dialog': await view.click('[data-act="cancel-run"]'); break;
      case 'dialog-submit': await view.click('.gg-dialog-primary'); break;
      case 'dialog-cancel': await view.click('.gg-dialog-cancel'); break;
      case 'artifact-delete': await view.click('[data-act="artifact-delete"]'); break;
      case 'open-annotation': await view.click('[data-act="open-annotation"]'); break;
      case 'attempt-menu':
      case 'run-more':
      case 'rerun-menu':
        await view.click(`[data-act="${step === 'run-more' ? 'run-more' : step}"]`);
        out[step] = shot(view, { menu: await outside.menu() });
        continue;
      default: throw new Error(`unknown step ${step}`);
    }
    out[step] = shot(view);
  }
  return out;
}
