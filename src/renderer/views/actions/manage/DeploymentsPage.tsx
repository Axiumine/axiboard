// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Management page of the deployments: the environments, what runs in each, and the history.
import type * as React from 'react';
import { shortSha } from '../../../../../shared/src/actions-model';
import type { ManageController } from './controller';
import { ErrorState, Loading } from './pieces';
import { GlobeIcon, StateIcon } from './icons';
import type { StateInfo } from './icons';
import { plural, relative } from './format';
import type { Deployment, DeploymentEnvironment, DeploymentsAnswer, ManageHost, ManageSnapshot } from './types';

const DEPLOY_BUCKETS: Record<string, string> = {
  active: 'success',
  success: 'success',
  inactive: 'neutral',
  destroyed: 'neutral',
  abandoned: 'cancelled',
  failure: 'failure',
  error: 'failure',
  in_progress: 'running',
  queued: 'queued',
  pending: 'queued',
  waiting: 'waiting',
};

/** actDeploymentState. */
export function deploymentState(d: Pick<Deployment, 'state' | 'status'>): StateInfo {
  const key = d.state === 'active' ? 'active' : d.status || d.state;
  const bucket = (key && DEPLOY_BUCKETS[key]) || 'neutral';
  const label = key ? `${key.charAt(0).toUpperCase()}${key.slice(1).replace(/_/g, ' ')}` : '';
  return { bucket, label, a11y: label };
}

/** The run, or the job, whose log made the deployment. */
function openRunLog(host: ManageHost, actions: NonNullable<Deployment['actions']>): void {
  const runId = Number(actions.runId);
  const jobId = Number(actions.jobId || '') || null;
  host.openRun(jobId ? { kind: 'job', runId, jobId, attempt: null } : { kind: 'run', runId, attempt: null, tab: 'summary' });
}

/** "View logs": the run of Actions that deployed, or the address the deployment gave. */
function LogLink({ dep, host }: Readonly<{ dep: Deployment; host: ManageHost }>): React.ReactElement | null {
  const { actions, logUrl } = dep;
  if (actions)
    return (
      <button type="button" className="act-link" data-act="deploy-log" data-run={actions.runId} data-job={actions.jobId || ''} onClick={() => openRunLog(host, actions)}>
        View logs
      </button>
    );
  if (!logUrl) return null;
  return (
    <button type="button" className="act-link" data-act="link-view" data-url={logUrl} data-title={dep.environment} onClick={() => host.openLink('link-view', { url: logUrl, title: dep.environment })}>
      View logs
    </button>
  );
}

function DeploymentRow({ dep, now, host }: Readonly<{ dep: Deployment; now: Date; host: ManageHost }>) {
  const state = deploymentState(dep);
  const { environmentUrl } = dep;
  return (
    <div className="act-tr" role="row">
      <span role="cell">
        <StateIcon state={state} size={13} /> <strong>{dep.environment}</strong> <span className="act-subtle">{state.label}</span>
      </span>
      <span role="cell">
        <span className="act-branch">{dep.ref || ''}</span>{' '}
        <button type="button" className="act-link act-mono" data-act="open-commit" data-sha={dep.sha} onClick={() => host.openLink('open-commit', { sha: dep.sha })}>
          {shortSha(dep.sha)}
        </button>
      </span>
      <span role="cell">{`${dep.creator || ''} · ${relative(dep.createdAt, now)}`}</span>
      <span role="cell">
        <LogLink dep={dep} host={host} />
        {environmentUrl ? (
          <>
            {' '}
            <button type="button" className="act-link" data-act="link-browser" data-url={environmentUrl} onClick={() => host.openLink('link-browser', { url: environmentUrl })}>
              Open
            </button>
          </>
        ) : null}
      </span>
    </div>
  );
}

type ActiveEnvironment = DeploymentEnvironment & { active: NonNullable<DeploymentEnvironment['active']> };

/** The card of an environment that has an active deployment: where it runs from, who put it there, and its address. */
function ActiveEnvCard({ env, now, host }: Readonly<{ env: ActiveEnvironment; now: Date; host: ManageHost }>) {
  const { active } = env;
  const siteUrl = active.environmentUrl;
  const by = active.creator ? ` · ${active.creator}` : '';
  return (
    <div className="act-env-card">
      <div className="act-env-name">
        <StateIcon state={{ bucket: 'success', label: 'Active', a11y: 'active' }} size={13} /> {env.name}
      </div>
      <div className="act-subtle">{`${active.ref || shortSha(active.sha)} · ${relative(active.createdAt, now)}${by}`}</div>
      {siteUrl ? (
        <button type="button" className="act-link" data-act="link-view" data-url={siteUrl} data-title={env.name} onClick={() => host.openLink('link-view', { url: siteUrl, title: env.name })}>
          {siteUrl}
        </button>
      ) : null}
    </div>
  );
}

function DeploymentsHead({ host, data }: Readonly<{ host: ManageHost; data: DeploymentsAnswer | null }>) {
  return (
    <div className="act-page-head">
      <div className="act-page-title">
        <h2>Deployments</h2>
        {data ? <span className="act-subtle">{plural(data.totalCount || 0, 'deployment')}</span> : null}
      </div>
      <div className="act-page-actions">
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="nav-github" data-page="deployments" title="Open GitHub's Deployments page here" onClick={() => host.openGitHubPage('deployments')}>
          <GlobeIcon size={12} />
        </button>
      </div>
    </div>
  );
}

function EnvChips({ controller, environment, envs }: Readonly<{ controller: ManageController; environment: string | null; envs: DeploymentEnvironment[] }>) {
  return (
    <div className="act-env-chips">
      <button type="button" className={`act-chip${!environment ? ' is-on' : ''}`} data-act="deploy-env" data-env="" onClick={() => controller.setEnvironment(null)}>
        All environments
      </button>
      {envs.map((e) => (
        <button type="button" key={e.name} className={`act-chip${environment === e.name ? ' is-on' : ''}`} data-act="deploy-env" data-env={e.name} onClick={() => controller.setEnvironment(e.name || null)}>
          {e.name}
        </button>
      ))}
    </div>
  );
}

function ActiveSection({ envs, now, host }: Readonly<{ envs: ActiveEnvironment[]; now: Date; host: ManageHost }>) {
  return (
    <div className="act-section">
      <div className="act-section-head">
        <h3>Active deployments</h3>
      </div>
      <div className="act-env-cards">
        {envs.map((e) => (
          <ActiveEnvCard key={e.name} env={e} now={now} host={host} />
        ))}
      </div>
    </div>
  );
}

function History({ controller, list, hasMore, now }: Readonly<{ controller: ManageController; list: Deployment[]; hasMore: boolean; now: Date }>) {
  return (
    <div className="act-section">
      <div className="act-section-head">
        <h3>Deployment history</h3>
      </div>
      {list.length ? (
        <div className="act-table act-deploys" role="table">
          {list.map((dep, i) => (
            <DeploymentRow key={`${dep.id ?? ''}-${i}`} dep={dep} now={now} host={controller.host} />
          ))}
        </div>
      ) : (
        <div className="act-empty-list">No deployments.</div>
      )}
      {hasMore ? (
        <div className="act-pager">
          <button
            type="button"
            className="ws-btn ws-btn--sm"
            data-act="deploy-more"
            onClick={() => {
              void controller.loadMoreDeployments();
            }}
          >
            Load more
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function DeploymentsPage({ controller, snap }: Readonly<{ controller: ManageController; snap: ManageSnapshot }>) {
  const { host } = controller;
  const d = snap.deployments;
  const entry = d.entry;
  const now = new Date();
  const head = <DeploymentsHead host={host} data={entry.data} />;
  if (!entry.data && entry.loading)
    return (
      <>
        {head}
        <Loading text="Reading deployments…" />
      </>
    );
  if (!entry.data && entry.error)
    return (
      <>
        {head}
        <ErrorState entry={entry} what="The deployments" host={host} />
      </>
    );
  const data = entry.data;
  if (!data) return head;
  const envs = data.environments || [];
  const activeEnvs = envs.filter((e): e is ActiveEnvironment => !!e.active);
  const list = [...(data.deployments || []), ...d.more.flatMap((p) => p.deployments || [])];
  const last = d.more.at(-1) ?? data;
  return (
    <>
      {head}
      <EnvChips controller={controller} environment={d.environment} envs={envs} />
      {activeEnvs.length ? <ActiveSection envs={activeEnvs} now={now} host={host} /> : null}
      <History controller={controller} list={list} hasMore={!!last.hasNextPage} now={now} />
    </>
  );
}
