// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Workboard tab of a project page: the project's Workboard, over the whole of the tab.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { showProjectTab } from '../project-page/routing';
import type { PProject } from '../projects/types';
import { desktopTablesHost } from './data/desktop-host';
import { desktopHost } from './desktop-host';
import { Workboard } from './Workboard';

export function WorkboardTab({ project, body }: Readonly<{ project: PProject; body: HTMLElement }>): ReactElement {
  // One for as long as the tab is there: the tables are read again for another host.
  const [tables] = useState(() => desktopTablesHost(() => showProjectTab(project, 'plan')));
  // The body is the page's: the sheet makes it a full-height column while this tab is in it.
  useEffect(() => {
    body.classList.add('wb-body');
    return () => body.classList.remove('wb-body');
  }, [body]);
  return <Workboard host={desktopHost} tables={tables} projectId={project.id} />;
}
