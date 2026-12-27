// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's Pipelines view, as GitHub's Actions view is: a side of pages (the pipelines, the CI/CD
// file, Manage) and the page beside it: the list, a pipeline with its stages, a job with its log, the CI/CD file, a
// Manage list; with the notice of the last change and the dialogs. It reads again while it is on screen.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { ACT_ICONS } from '../../actions/run/icons';
import type { SubviewProps } from '../subview-props';
import { CiPage } from './CiPage';
import { Dialogs } from './Dialogs';
import { JobPage } from './JobPage';
import { ListPage } from './ListPage';
import { ManagePage, SECTION_TITLES } from './ManagePage';
import { PipelinePage } from './PipelinePage';
import { storeFor } from './store';
import type { PipelinesStore } from './store';
import type { Page, Section } from './types';

/** How often the view looks whether something on screen is due to be read again. */
export const POLL_MS = 2000;

const SECTIONS: Section[] = ['schedules', 'runners', 'environments', 'deployments'];
const SECTION_ICONS: Record<Section, ReactElement> = { schedules: ACT_ICONS.calendar(14), runners: ACT_ICONS.server(14), environments: ACT_ICONS.globe(14), deployments: ACT_ICONS.rocket(14) };

function NavItem({ on, icon, label, onClick, id }: Readonly<{ on: boolean; icon: ReactElement; label: string; onClick: () => void; id: string }>): ReactElement {
  return (
    <button type="button" className={`act-nav-item${on ? ' is-on' : ''}`} data-nav={id} aria-current={on ? 'page' : undefined} onClick={onClick}>
      {icon}
      <span className="act-nav-label">{label}</span>
    </button>
  );
}

/** The side: where the view can go. A pipeline or a job is under the list. */
function Side({ store }: Readonly<{ store: PipelinesStore }>): ReactElement {
  const { page } = store;
  const here = (kind: Page['kind']): boolean => page.kind === kind;
  const go = (next: Page): void => {
    if (JSON.stringify(next) !== JSON.stringify(page)) store.go(next);
  };
  return (
    <nav className="act-side" aria-label="Pipelines">
      <div className="act-side-section">
        <NavItem
          id="pipelines"
          on={here('list') || here('pipeline') || here('job')}
          icon={ACT_ICONS.workflow(14)}
          label="Pipelines"
          onClick={() => {
            store.goHome();
          }}
        />
        <NavItem id="ci" on={here('ci')} icon={ACT_ICONS.file(14)} label="CI/CD file" onClick={() => go({ kind: 'ci' })} />
      </div>
      <div className="act-side-section">
        <div className="act-side-head">Management</div>
        {SECTIONS.map((section) => (
          <NavItem key={section} id={section} on={page.kind === 'manage' && page.section === section} icon={SECTION_ICONS[section]} label={SECTION_TITLES[section]} onClick={() => go({ kind: 'manage', section })} />
        ))}
      </div>
    </nav>
  );
}

function Main({ store, base }: Readonly<{ store: PipelinesStore; base: string }>): ReactElement {
  const { page } = store;
  switch (page.kind) {
    case 'list':
      return <ListPage store={store} base={base} />;
    case 'pipeline':
      return <PipelinePage store={store} id={page.id} />;
    case 'job':
      return <JobPage store={store} id={page.id} />;
    case 'ci':
      return <CiPage store={store} base={base} />;
    case 'manage':
      return <ManagePage store={store} section={page.section} />;
  }
}

export function PipelinesView({ ctl, repo, target }: Readonly<SubviewProps>): ReactElement {
  const store = storeFor(ctl.project.id, repo.path, target.remote);
  useSyncExternalStore(store.subscribe, store.getVersion);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    store.open();
    // Off the page (another view of the Git tab, another tab) the view is kept until GitLab is drawn again: it asks nothing.
    const timer = setInterval(() => {
      if (root.current?.isConnected) store.poll();
    }, POLL_MS);
    return () => {
      clearInterval(timer);
      store.dispose();
    };
  }, [store]);
  const base = `https://${target.host}/${target.path}`;
  return (
    <div className="act-shell" id="gitlab-pipelines" data-gitlab-pipelines="" ref={root}>
      <div className="act-layout">
        <Side store={store} />
        <section className="act-main" id="gitlab-pipelines-main">
          {store.notice ? (
            <div className={`act-banner${store.notice.error ? ' act-banner--warn' : ' act-banner--quiet'}`} role={store.notice.error ? 'alert' : 'status'} id="gitlab-pipelines-notice">
              <span>{store.notice.text}</span>
              <button type="button" className="act-link" data-act="dismiss-notice" onClick={() => store.setNotice(null)}>
                Dismiss
              </button>
            </div>
          ) : null}
          <Main store={store} base={base} />
        </section>
      </div>
      <Dialogs store={store} />
    </div>
  );
}
