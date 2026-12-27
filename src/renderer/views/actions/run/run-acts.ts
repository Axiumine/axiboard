// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The clicks of the run page, by their data-act: moving around it, its menus,
// what it asks of GitHub, and its links.
import { PICONS as MENU_ICONS } from '../../../ui/icons';
import { optionalApi } from '../../../state/optional-api';
import type { Act, ActContext } from './act-context';
import { actApi } from './act-api';
import { AM } from './format';
import { fitZoom } from './RunPage';
import { findJob, openCommit } from './run-parts';
import { approveForkRequest, cancelRequest, deleteArtifactRequest, deleteLogsRequest, deleteRunRequest, forceCancelRequest } from './run-dialogs';
import type { MenuItem, RunInfo } from './types';

const openJob: Act = ({ store, host, page }, target) => {
  const job = findJob(store, target.dataset.id);
  host.go({ kind: 'job', runId: page.runId || Number(job?.runId), jobId: Number(target.dataset.id), attempt: page.attempt || null }, { replace: page.kind === 'job' });
};

const toggleGraph: Act = ({ store, repaint }, target) => {
  const key = String(target.dataset.key);
  if (store.graphOpen.has(key)) store.graphOpen.delete(key);
  else store.graphOpen.add(key);
  repaint();
};

const zoom: Act = ({ store, repaint }, target) => {
  const by = Number(target.dataset.by);
  store.zoom = by === 0 ? fitZoom(target.closest('.act-graph-wrap')?.querySelector('.act-graph-scroll')) : Math.min(1.6, Math.max(0.4, Math.round((store.zoom + by * 0.1) * 10) / 10));
  repaint();
};

const attemptMenu: Act = ({ host, page, entryData }, target) => {
  if (!entryData) return;
  const total = entryData.attempts || 1;
  const tab = page.kind === 'run' ? page.tab || 'summary' : 'summary';
  const items: MenuItem[] = [];
  for (let n = total; n >= 1; n--) {
    items.push({
      label: n === total ? `Latest #${n}` : `Attempt #${n}`,
      icon: n === entryData.attempt ? MENU_ICONS.check(12) : '',
      onClick: () => {
        host.go({ kind: 'run', runId: page.runId, attempt: n === total ? null : n, tab }, { replace: true });
      },
    });
  }
  host.menu(items, target);
};

const rerunMenu: Act = ({ host, run, entryData }, target) => {
  if (!run || !entryData) return;
  const failed = entryData.jobs.some((j) => ['failure', 'cancelled', 'timed_out'].includes(String(j.conclusion)));
  const items: MenuItem[] = [{ label: 'Re-run all jobs', onClick: () => host.rerunDialog?.(run, { failedOnly: false }) }];
  if (failed) items.push({ label: 'Re-run failed jobs', onClick: () => host.rerunDialog?.(run, { failedOnly: true }) });
  host.menu(items, target);
};

/** What "…" offers those who may write: stopping a run that goes on, deleting one that is over. */
function writeItems({ canWrite, ask, host }: ActContext, run: RunInfo, active: boolean): MenuItem[] {
  if (!canWrite) return [];
  if (active)
    return [
      { sep: true },
      {
        label: 'Force cancel workflow',
        danger: true,
        onClick: () => {
          ask(forceCancelRequest(run));
        },
      },
    ];
  return [
    { sep: true },
    {
      label: 'Delete all logs',
      danger: true,
      onClick: () => {
        ask(deleteLogsRequest(run));
      },
    },
    {
      label: 'Delete workflow run',
      danger: true,
      onClick: () => {
        ask(
          deleteRunRequest(run, () => {
            host.back();
          }),
        );
      },
    },
  ];
}

const runMore: Act = (ctx, target) => {
  const { run, host, page, saveLog } = ctx;
  if (!run) return;
  const active = AM.isActive(run.status);
  host.menu(
    [
      {
        label: 'View workflow file',
        onClick: () => {
          host.go({ kind: 'run', runId: page.runId, attempt: page.attempt, tab: 'workflow' });
        },
      },
      {
        label: 'Download log archive',
        disabled: active,
        onClick: () => {
          void saveLog({ runId: run.id, attempt: page.attempt || null, suggestedName: `logs_${run.id}` });
        },
      },
      ...writeItems(ctx, run, active),
    ],
    target,
  );
};

async function showAnnotation({ repoPath, repo, host }: ActContext, { path: rel, sha, line }: DOMStringMap): Promise<void> {
  const opened: unknown = rel && !rel.startsWith('/') && !rel.split('/').includes('..') ? await actApi<object>('openFileWindow', `${repoPath.replace(/\/$/, '')}/${rel}`) : false;
  if (opened === true) return;
  if (!repo || !rel) return;
  const file = rel.split('/').map(encodeURIComponent).join('/');
  const anchor = line ? `#L${line}` : '';
  host.openWeb(`https://${repo.host}/${repo.owner}/${repo.repo}/blob/${sha || 'HEAD'}/${file}${anchor}`, rel);
}

const openPullRequest: Act = ({ repo, host }, target) => {
  if (repo) host.openWeb(`https://${repo.host}/${repo.owner}/${repo.repo}/pull/${encodeURIComponent(String(target.dataset.number))}`, `#${target.dataset.number}`);
};

/** 'retry' is not here: the error block's own button reads again. */
export const RUN_ACTS: ReadonlyMap<string | undefined, Act> = new Map<string | undefined, Act>([
  [
    'back',
    ({ host }) => {
      host.back();
    },
  ],
  [
    'run-tab',
    ({ host, page }, target) => {
      host.go({ kind: 'run', runId: page.runId, attempt: page.attempt, tab: target.dataset.tab || 'summary' });
    },
  ],
  ['open-job', openJob],
  ['graph-toggle', toggleGraph],
  ['zoom', zoom],
  ['attempt-menu', attemptMenu],
  ['rerun-menu', rerunMenu],
  [
    'cancel-run',
    ({ run, ask }) => {
      if (run) ask(cancelRequest(run));
    },
  ],
  ['run-more', runMore],
  [
    'approve-fork',
    ({ run, ask }) => {
      if (run) ask(approveForkRequest(run));
    },
  ],
  [
    'review-deployments',
    ({ run, entryData, review }) => {
      if (run && entryData) review(run, entryData.pendingDeployments || []);
    },
  ],
  [
    'artifact-download',
    ({ run, saveArtifact }, target) => {
      if (run) void saveArtifact(run.id, String(target.dataset.name));
    },
  ],
  [
    'artifact-delete',
    ({ ask }, target) => {
      ask(deleteArtifactRequest(target.dataset.name, Number(target.dataset.id)));
    },
  ],
  [
    'open-commit',
    ({ host, repo }, target) => {
      openCommit(host, repo, target.dataset.sha);
    },
  ],
  ['open-pr', openPullRequest],
  [
    'open-annotation',
    (ctx, target) => {
      void showAnnotation(ctx, target.dataset);
    },
  ],
  [
    'link-view',
    ({ host }, target) => {
      host.openWeb(String(target.dataset.url), target.dataset.title || 'GitHub');
    },
  ],
  [
    'link-window',
    (_ctx, target) => {
      void optionalApi()?.openWebWindow?.(target.dataset.url, target.dataset.title || 'GitHub');
    },
  ],
  [
    'link-browser',
    (_ctx, target) => {
      void optionalApi()?.openExternal?.(target.dataset.url);
    },
  ],
]);
