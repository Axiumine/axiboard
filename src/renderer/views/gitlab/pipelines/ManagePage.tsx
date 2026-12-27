// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Manage page of the Pipelines view: the project's pipeline schedules, runners, environments or deployments, each a
// page of GitLab's own list with its filter.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Deployments, Environments, Runners, Schedules } from './ManageLists';
import { ErrorBlock, Loading, PICONS, PageHead, Pager } from './parts';
import type { PipelinesStore } from './store';
import type { Deployment, Environment, ManageAnswer, Runner, Schedule, Section } from './types';

export const SECTION_TITLES: Record<Section, string> = { schedules: 'Schedules', runners: 'Runners', environments: 'Environments', deployments: 'Deployments' };

function EnvironmentFilter({ store }: Readonly<{ store: PipelinesStore }>): ReactElement {
  const state = store.manageFilters.environments.state;
  return (
    <div className="act-env-chips" role="group" aria-label="State of the environments">
      {['available', 'stopped'].map((value) => (
        <button key={value} type="button" className={`act-chip${state === value ? ' is-on' : ''}`} data-act="environments-state" data-state={value} aria-pressed={state === value} onClick={() => store.setManage('environments', { state: value })}>
          {value === 'available' ? 'Available' : 'Stopped'}
        </button>
      ))}
    </div>
  );
}

function DeploymentFilter({ store }: Readonly<{ store: PipelinesStore }>): ReactElement {
  const [typed, setTyped] = useState(store.manageFilters.deployments.environment);
  const apply = (): void => {
    if (typed.trim() !== store.manageFilters.deployments.environment) store.setManage('deployments', { environment: typed.trim() });
  };
  return (
    <label className="pr-search act-search act-search--small">
      {PICONS.search(12)}
      <input
        type="search"
        placeholder="Environment"
        aria-label="Environment"
        autoComplete="off"
        spellCheck={false}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={apply}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply();
        }}
      />
    </label>
  );
}

/** The items of the section asked for: what main answers for a section is that section's items (the overload says so). */
function itemsOf<S extends Section>(data: ManageAnswer, section: S): { schedules: Schedule[]; runners: Runner[]; environments: Environment[]; deployments: Deployment[] }[S];
function itemsOf(data: ManageAnswer): object {
  return data.items;
}

function Body({ section, data, store }: Readonly<{ section: Section; data: ManageAnswer; store: PipelinesStore }>): ReactElement {
  const now = new Date();
  switch (section) {
    case 'schedules':
      return <Schedules items={itemsOf(data, 'schedules')} store={store} now={now} />;
    case 'runners':
      return <Runners items={itemsOf(data, 'runners')} />;
    case 'environments':
      return <Environments items={itemsOf(data, 'environments')} store={store} />;
    case 'deployments':
      return <Deployments items={itemsOf(data, 'deployments')} store={store} now={now} />;
  }
}

export function ManagePage({ store, section }: Readonly<{ store: PipelinesStore; section: Section }>): ReactElement {
  const entry = store.slot(store.manages, store.manageKey(section));
  const title = SECTION_TITLES[section];
  let body: ReactElement;
  if (entry.data) body = <Body section={section} data={entry.data} store={store} />;
  else if (entry.error) body = <ErrorBlock error={entry.error} code={entry.code} what={title} onRetry={() => void store.loadManage(section)} />;
  else body = <Loading text={`Reading ${title.toLowerCase()}…`} />;
  return (
    <>
      <PageHead title={title} sub={section === 'runners' ? 'The runners that can take the jobs of this project' : undefined}>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="refresh" title="Read again" aria-label="Read again" onClick={() => void store.loadManage(section)}>
          {PICONS.refresh(13)}
        </button>
        {section === 'schedules' ? (
          <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="schedule-new" onClick={() => store.openDialog({ kind: 'schedule', schedule: null })}>
            New schedule
          </button>
        ) : null}
      </PageHead>
      {section === 'environments' ? <EnvironmentFilter store={store} /> : null}
      {section === 'deployments' ? <DeploymentFilter store={store} /> : null}
      {entry.error && entry.data ? (
        <div className="act-banner act-banner--warn">
          <span>{entry.error}</span>
        </div>
      ) : null}
      {body}
      {entry.data ? <Pager page={entry.data.page} nextPage={entry.data.nextPage} onPage={(page) => store.setManage(section, { page })} /> : null}
    </>
  );
}
