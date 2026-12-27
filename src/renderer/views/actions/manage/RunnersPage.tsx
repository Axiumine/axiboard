// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Management page of the self-hosted runners: their status and labels, and changing or removing one.
import * as React from 'react';
import { optionalApi } from '../../../state/optional-api';
import { pageDeps } from '../page-deps';
import type { ManageController } from './controller';
import { ErrorState, Loading } from './pieces';
import { confirmEdit } from './confirm';
import { DotsIcon, GlobeIcon } from './icons';
import type { ManageHost, ManageSnapshot, Runner } from './types';

const RUNNER_WORDS: Record<string, string> = { idle: 'Idle', active: 'Active', offline: 'Offline' };

/** actRunnerLabelsDialog. */
function runnerLabelsDialog(controller: ManageController, runner: Runner) {
  const custom = runner.labels.filter((l) => l.custom).map((l) => l.name);
  const fixed = runner.labels.filter((l) => !l.custom).map((l) => l.name);
  const labels = React.createRef<HTMLInputElement>();
  confirmEdit(controller, {
    title: `Labels of ${runner.name}`,
    body: (
      <div className="act-form">
        <p className="act-subtle">
          Set by GitHub:{' '}
          {fixed.length
            ? fixed.map((l, i) => (
                <React.Fragment key={i}>
                  {i ? ' ' : ''}
                  <span className="act-label">{l}</span>
                </React.Fragment>
              ))
            : 'none'}
        </p>
        <label className="act-field">
          <span>Custom labels, separated by commas</span>
          <input type="text" id="act-runner-labels" defaultValue={custom.join(', ')} spellCheck={false} ref={labels} />
        </label>
      </div>
    ),
    primaryLabel: 'Save labels',
    focusSelector: '#act-runner-labels',
    params: () => ({
      kind: 'runner-labels',
      runnerId: runner.id,
      labels: /* v8 ignore next -- @preserve the field is mounted while the dialog can be submitted */ (labels.current?.value ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    }),
    after: () => {
      void controller.loadRunners({ quiet: true });
    },
  });
}

function openRunnerMenu(controller: ManageController, runner: Runner, anchor: HTMLElement) {
  pageDeps.showContextMenu(
    [
      {
        label: 'Copy label',
        onClick: () => {
          void optionalApi()?.writeClipboard?.(runner.labels.map((l) => l.name).join(', '));
        },
      },
      { label: 'Edit labels…', onClick: () => runnerLabelsDialog(controller, runner) },
      { sep: true },
      {
        label: 'Remove runner',
        danger: true,
        onClick: () =>
          confirmEdit(controller, {
            title: `Remove ${runner.name}?`,
            body: <p>GitHub forgets the runner; the machine keeps its files. To use it again, configure it again.</p>,
            primaryLabel: 'Remove runner',
            danger: true,
            params: { kind: 'runner-remove', runnerId: runner.id },
            after: () => {
              void controller.loadRunners({ quiet: true });
            },
          }),
      },
    ],
    { anchor },
  );
}

function RunnersHead({ host, canAdmin }: Readonly<{ host: ManageHost; canAdmin: boolean }>) {
  return (
    <div className="act-page-head">
      <div className="act-page-title">
        <h2>Runners</h2>
        <span className="act-subtle">Self-hosted runners of this repository</span>
      </div>
      <div className="act-page-actions">
        <button type="button" className="ws-btn ws-btn--sm" data-act="nav-github" data-page="runners" title="GitHub-hosted runners and the organization's runners, on GitHub" onClick={() => host.openGitHubPage('runners')}>
          <GlobeIcon size={11} />
          <span>GitHub-hosted runners</span>
        </button>
        {canAdmin ? (
          <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="nav-github" data-page="newRunner" title="GitHub's page with the commands that add one" onClick={() => host.openGitHubPage('newRunner')}>
            <GlobeIcon size={11} />
            <span>New self-hosted runner</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

function RunnerRow({ controller, runner: r }: Readonly<{ controller: ManageController; runner: Runner }>) {
  return (
    <div className="act-tr" role="row">
      <span role="cell">
        <strong>{r.name}</strong> <span className="act-subtle">{`${r.os}${r.ephemeral ? ' · ephemeral' : ''}`}</span>
      </span>
      <span role="cell">
        <span className={`act-runner-status act-runner-status--${r.status}`}>{`● ${RUNNER_WORDS[r.status] || r.status}`}</span>
      </span>
      <span role="cell">
        {r.labels.map((l, i) => (
          <React.Fragment key={`${l.name}${i}`}>
            {i ? ' ' : null}
            <span className={`act-label${l.custom ? ' act-label--custom' : ''}`}>{l.name}</span>
          </React.Fragment>
        ))}
      </span>
      <span role="cell">
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="runner-menu" data-id={r.id} title="Runner options" aria-label={`Options of ${r.name}`} onClick={(e) => openRunnerMenu(controller, r, e.currentTarget)}>
          <DotsIcon size={13} />
        </button>
      </span>
    </div>
  );
}

function RunnersTable({ controller, runners }: Readonly<{ controller: ManageController; runners: Runner[] }>) {
  return (
    <div className="act-table act-runners" role="table">
      <div className="act-tr act-th" role="row">
        <span role="columnheader">Runner</span>
        <span role="columnheader">Status</span>
        <span role="columnheader">Labels</span>
        <span role="columnheader" />
      </div>
      {runners.map((r) => (
        <RunnerRow key={r.id} controller={controller} runner={r} />
      ))}
    </div>
  );
}

export function RunnersPage({ controller, snap }: Readonly<{ controller: ManageController; snap: ManageSnapshot }>) {
  const { host } = controller;
  const entry = snap.runners;
  const canAdmin = !!entry.data?.admin;
  const head = <RunnersHead host={host} canAdmin={canAdmin} />;
  if (!entry.data && entry.loading)
    return (
      <>
        {head}
        <Loading text="Reading runners…" />
      </>
    );
  if (!entry.data && entry.error)
    return (
      <>
        {head}
        <ErrorState entry={entry} what="The runners" host={host} />
      </>
    );
  const data = entry.data;
  if (!data) return head;
  if (!canAdmin)
    return (
      <>
        {head}
        <div className="act-empty-list">GitHub shows a repository&apos;s self-hosted runners to its admins only, and your account is not one of them here.</div>
      </>
    );
  const runners = data.runners || [];
  if (!runners.length)
    return (
      <>
        {head}
        <div className="act-empty-list">This repository has no self-hosted runners. Its jobs run on GitHub-hosted runners, or on the organization&apos;s.</div>
      </>
    );
  return (
    <>
      {head}
      <RunnersTable controller={controller} runners={runners} />
    </>
  );
}
