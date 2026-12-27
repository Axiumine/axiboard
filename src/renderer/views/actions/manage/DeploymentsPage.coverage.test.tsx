// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Deployments page drawn from a controller's snapshot: its states, the environments, the history and what each
// button asks of the tab around it.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { need } from '../../../../../testing/need-value';
import { entry, controllerWith, manageLifecycle } from '../../../../../testing/manage-view-rig';
import { DeploymentsPage, deploymentState } from './ManageView';
import type { Deployment, DeploymentsAnswer } from './types';

manageLifecycle();

describe('Deployments', () => {
  const dep = (id: number, patch: Partial<Deployment> = {}): Deployment => ({ id, environment: 'production', state: 'success', status: 'success', ref: 'main', sha: 'abcdef1234567890', creator: 'dev', createdAt: '2026-01-01T00:00:00Z', ...patch });
  const answer = (patch: Partial<DeploymentsAnswer> = {}): DeploymentsAnswer => ({ ok: true, totalCount: 2, environments: [], deployments: [dep(1)], hasNextPage: false, endCursor: null, ...patch });
  const snapWith = (data: DeploymentsAnswer, more: DeploymentsAnswer[] = [], environment: string | null = null) => ({ deployments: { environment, entry: entry({ data }), more } });

  test('the head counts the deployments, and a page being read or failed says so', () => {
    const loading = controllerWith(true, { page: 'deployments', deployments: { environment: null, entry: entry({ loading: true }), more: [] } });
    render(<DeploymentsPage controller={loading.controller} snap={loading.snap} />);
    expect(screen.getByText('Reading deployments…')).toBeInTheDocument();
    cleanup();
    const failed = controllerWith(true, { page: 'deployments', deployments: { environment: null, entry: entry({ error: 'no', errorCode: 'not-found' }), more: [] } });
    render(<DeploymentsPage controller={failed.controller} snap={failed.snap} />);
    expect(screen.getByText('Not found on GitHub')).toBeInTheDocument();
    cleanup();
    const empty = controllerWith(true, { page: 'deployments', deployments: { environment: null, entry: entry(), more: [] } });
    const { container } = render(<DeploymentsPage controller={empty.controller} snap={empty.snap} />);
    expect(container.querySelector('.act-env-chips')).toBeNull();
  });

  test('environments are chips that filter, the active ones have cards, and an empty history says so', () => {
    const data = answer({
      totalCount: 0,
      deployments: [],
      environments: [
        { name: 'production', active: { ref: 'v1', sha: 'abcdef1234567890', createdAt: '2026-01-01', creator: 'dev', environmentUrl: 'https://shop.example.com' } },
        { name: 'staging', active: { ref: null, sha: '1234567890abcdef', createdAt: null, creator: null, environmentUrl: null } },
        { name: 'preview', active: null },
      ],
    });
    const { controller, snap, log } = controllerWith(true, { page: 'deployments', ...snapWith(data, [], 'production') });
    const setEnvironment = vi.spyOn(controller, 'setEnvironment').mockImplementation(() => {});
    render(<DeploymentsPage controller={controller} snap={snap} />);
    expect(screen.getByText('0 deployments')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'production' })).toHaveClass('is-on');
    expect(screen.getByRole('button', { name: 'All environments' })).not.toHaveClass('is-on');
    fireEvent.click(screen.getByRole('button', { name: 'All environments' }));
    fireEvent.click(screen.getByRole('button', { name: 'preview' }));
    expect(setEnvironment.mock.calls).toEqual([[null], ['preview']]);
    expect(screen.getAllByText(/ · /).map((node) => node.textContent)).toEqual(['v1 · 2 days ago · dev', '1234567 · 2 days ago']);
    fireEvent.click(screen.getByRole('button', { name: 'https://shop.example.com' }));
    expect(log).toEqual(['link-view {"url":"https://shop.example.com","title":"production"}']);
    expect(screen.getByText('No deployments.')).toBeInTheDocument();
  });

  test('a chip of an environment with no name asks for all of them, and a deployment with no id still has a row', () => {
    const data = answer({ environments: [{ name: '' }], deployments: [{ environment: 'production', sha: 'abcdef1234567890' }] });
    const { controller, snap } = controllerWith(true, { page: 'deployments', ...snapWith(data) });
    const setEnvironment = vi.spyOn(controller, 'setEnvironment').mockImplementation(() => {});
    const { container } = render(<DeploymentsPage controller={controller} snap={snap} />);
    fireEvent.click(need(container.querySelectorAll<HTMLElement>('.act-chip').item(1), 'chip'));
    expect(setEnvironment).toHaveBeenCalledWith(null);
    expect(container.querySelectorAll('.act-deploys [role="row"]')).toHaveLength(1);
  });

  test('a deployment links to its run or job, to a log URL, to its commit and to its site', () => {
    const weird = dep(4, { state: 'weird' });
    Reflect.set(weird, 'status', undefined);
    const data = answer({
      totalCount: 1,
      deployments: [dep(1, { actions: { runId: 10, jobId: 20 }, environmentUrl: 'https://site.example.com' }), dep(2, { actions: { runId: 11 }, ref: null }), dep(3, { logUrl: 'https://ci.example.com/3', creator: null }), weird],
    });
    const { controller, snap, log } = controllerWith(true, { page: 'deployments', ...snapWith(data) });
    render(<DeploymentsPage controller={controller} snap={snap} />);
    expect(screen.getByText('1 deployment')).toBeInTheDocument();
    const logs = screen.getAllByRole('button', { name: 'View logs' });
    expect(logs).toHaveLength(3);
    fireEvent.click(need(logs.at(0), 'job log'));
    fireEvent.click(need(logs.at(1), 'run log'));
    fireEvent.click(need(logs.at(2), 'url log'));
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    fireEvent.click(need(screen.getAllByRole('button', { name: 'abcdef1' }).at(0), 'commit'));
    expect(log).toEqual(['run {"kind":"job","runId":10,"jobId":20,"attempt":null}', 'run {"kind":"run","runId":11,"attempt":null,"tab":"summary"}', 'link-view {"url":"https://ci.example.com/3","title":"production"}', 'link-browser {"url":"https://site.example.com"}', 'open-commit {"sha":"abcdef1234567890"}']);
  });

  test('Load more asks for the next page, from the last page that was added', () => {
    const first = controllerWith(true, { page: 'deployments', ...snapWith(answer({ hasNextPage: true })) });
    const load = vi.spyOn(first.controller, 'loadMoreDeployments').mockResolvedValue();
    render(<DeploymentsPage controller={first.controller} snap={first.snap} />);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(load).toHaveBeenCalledTimes(1);
    cleanup();
    const more = controllerWith(true, { page: 'deployments', ...snapWith(answer({ hasNextPage: true }), [answer({ hasNextPage: false, deployments: [dep(9)] })]) });
    render(<DeploymentsPage controller={more.controller} snap={more.snap} />);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(within(need(document.querySelector<HTMLElement>('.act-deploys'), 'table')).getAllByRole('row')).toHaveLength(2);
  });

  test('a deployment page that answered with no list or environments draws an empty history', () => {
    const { controller, snap } = controllerWith(true, { page: 'deployments', ...snapWith({ ok: true }, [{ ok: true }]) });
    render(<DeploymentsPage controller={controller} snap={snap} />);
    expect(screen.getByText('No deployments.')).toBeInTheDocument();
  });
});

describe('deploymentState', () => {
  test.each([
    [{ state: 'active' }, { bucket: 'success', label: 'Active' }],
    [
      { state: 'inactive', status: 'in_progress' },
      { bucket: 'running', label: 'In progress' },
    ],
    [{ state: 'queued' }, { bucket: 'queued', label: 'Queued' }],
    [{ state: 'strange' }, { bucket: 'neutral', label: 'Strange' }],
    [{}, { bucket: 'neutral', label: '' }],
  ])('%j is %j', (input, expected) => {
    expect(deploymentState(input)).toMatchObject(expected);
  });
});
