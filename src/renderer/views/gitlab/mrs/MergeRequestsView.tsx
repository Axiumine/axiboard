// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab's Merge Requests view, as the Pull Requests tab of GitHub: the list of the shown project, a merge request's
// page, and the new merge request page. The tab gives it the folder and the project it is on; what it reads and keeps is in
// controller.ts (one state for each project and folder).
import { useEffect, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import type { SubviewProps } from '../subview-props';
import { mrsController } from './controller';
import { MrList } from './MrList';
import { MrPage } from './MrPage';
import { NewMr } from './NewMr';
import type { MrSource } from './MrRow';

export function MergeRequestsView({ ctl: tab, repo, target }: Readonly<SubviewProps>): ReactElement {
  const ctl = mrsController(tab.project, repo.path, target);
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  useEffect(() => { void ctl.open(); }, [ctl, target.host, target.path, target.remote]);
  const { data } = ctl;
  const source: MrSource = { project: tab.project, repoPath: repo.path, host: target.host, fullPath: target.path };
  const { view } = data;
  if (view.kind === 'mr') return <MrPage ctl={ctl} data={data} source={source} iid={view.iid} />;
  if (view.kind === 'new') return <NewMr ctl={ctl} data={data} />;
  return <MrList ctl={ctl} data={data} source={source} />;
}
