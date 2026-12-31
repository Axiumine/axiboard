// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run page and the job page in React against the goldens captured from the
// legacy view (by a capture test deleted with actions-run-view.js): the same canned window.api and the
// same steps give the same #act-main, notice, dialog and api calls. The tab
// around the page (notice line, going to another page, context menus, the rate
// notice) is stood in for by a small harness, as the legacy shell does it.
// Run: npx vitest run src/renderer/views/actions/run/run.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import '../../../../../testing/pull-requests-page-setup';
import * as React from 'react';
import { test } from 'vitest';
import path from 'node:path';
import { PICONS } from './icons';
import { RunView } from './RunView';
import { drive } from './run-driver';
import { NOW, REPO_PATH, SCENARIOS } from './run-scenarios';
import type { MenuItem, Notice, Rate, RunHost, RunPageRef } from './types';
import { golden } from '../../../../../testing/golden-api';
import { must } from '../../../../../testing/must';
import { fieldsOf } from '../../../../common/unknown-values';

const GOLDENS = path.join(import.meta.dirname, '../../../../../testing/golden/r8/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

interface Controller {
  setPage(page: RunPageRef): void;
  menu: MenuItem[];
}

/** What the tab's shell gives the page: the notice line (prNoticeHtml), the page it is on, and context menus. */
function Harness({ initial, repo, canWrite, controller }: Readonly<{ initial: RunPageRef; repo: { host: string; owner: string; repo: string }; canWrite: boolean; controller: Controller }>): React.ReactElement {
  const [page, setPage] = React.useState<RunPageRef>(initial);
  const [notice, setNotice] = React.useState<Notice | null>(null);
  controller.setPage = setPage;
  const host = React.useMemo<RunHost>(
    () => ({
      go: (next) => {
        setPage(next);
      },
      back: () => {},
      notice: (n) => setNotice(n),
      openWeb: () => {},
      menu: (items) => {
        controller.menu = items;
      },
      // actSchedule: a nearly used up hourly budget stops the polling and says so.
      rate: (rate: Rate) => {
        setNotice((current) => {
          if (current || rate.remaining >= 200) return current;
          const at = rate.resetAt ? new Date(rate.resetAt).toTimeString().slice(0, 5) : 'within the hour';
          return { kind: 'error', text: `GitHub's hourly budget for this account is almost used up (${rate.remaining} requests left): the view stops reading by itself until ${at}. Refresh still works.` };
        });
      },
    }),
    [controller],
  );
  return (
    <>
      <div id="act-notice">
        {notice ? (
          <div className={`wt-notice wt-notice--${notice.kind}`} role="status">
            {notice.kind === 'busy' ? <span className="git-loading-dot" /> : null}
            <span className="wt-notice-text">{notice.text}</span>
            {notice.kind === 'busy' ? null : (
              <button type="button" className="wt-notice-close" title="Dismiss" aria-label="Dismiss">
                {PICONS.x(10)}
              </button>
            )}
          </div>
        ) : null}
      </div>
      <section className="act-main" id="act-main">
        <RunView projectId="p1" repoPath={REPO_PATH} remote={null} canWrite={canWrite} repo={repo} page={page} host={host} />
      </section>
    </>
  );
}

async function renderRun(name: string) {
  const scenario = must(SCENARIOS[name], name);
  const getWorkflows = scenario.results.getActionsWorkflows;
  if (typeof getWorkflows !== 'function') throw new Error(`the scenario ${name} has no workflows`);
  const info = fieldsOf(fieldsOf(await Reflect.apply(getWorkflows, undefined, [])).repo);
  const repo = { host: String(info.host), owner: String(info.owner), repo: String(info.repo) };
  const open = scenario.open;
  const initial: RunPageRef = open.jobId ? { kind: 'job', runId: open.runId, jobId: open.jobId, attempt: open.attempt ?? null } : { kind: 'run', runId: open.runId, attempt: open.attempt ?? null, tab: 'summary' };
  const controller: Controller = { setPage: () => {}, menu: [] };
  const react = await golden.renderReact(React.createElement(Harness, { initial, repo, canWrite: info.canWrite === true, controller }), { results: scenario.results, time: NOW });
  return { react, controller, initial };
}

/** A row of a context menu as the golden holds it: its label and what marks it. */
function menuRow(item: MenuItem): string {
  if (item.sep) return '---';
  const marks = [item.danger ? ' [danger]' : '', item.disabled ? ' [disabled]' : '', item.icon ? ' [icon]' : ''];
  return `${item.label}${marks.join('')}`;
}

for (const name of Object.keys(SCENARIOS)) {
  test(`run React equals legacy: ${name}`, { skip, timeout: TIMEOUT }, async () => {
    const { react, controller, initial } = await renderRun(name);
    const out = await drive(react, must(SCENARIOS[name], name).steps, {
      usageTab: () => react.run(() => controller.setPage({ kind: 'run', runId: initial.runId, attempt: initial.attempt, tab: 'usage' })),
      menuItem: (label: string) =>
        react.run(() => {
          const item = controller.menu.find((i) => i.label === label);
          if (!item) throw new Error(`no menu item ${label}`);
          item.onClick?.();
        }),
      menu: () => Promise.resolve(controller.menu.map(menuRow)),
    });
    await react.unmount();
    golden.matchGolden(`run-${name}`, out, { dir: GOLDENS });
  });
}
