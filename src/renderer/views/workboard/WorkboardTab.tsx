// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Workboard tab of a project page: the project's board, over the whole of the tab.
import { useEffect } from 'react';
import type { ReactElement } from 'react';
import type { PProject } from '../projects/types';
import { Board } from './board';
import { desktopHost } from './desktop-host';

export function WorkboardTab({ project, body }: Readonly<{ project: PProject; body: HTMLElement }>): ReactElement {
  // The body is the page's: the sheet makes it a full-height column while this tab is in it.
  useEffect(() => {
    body.classList.add('wb-body');
    return () => body.classList.remove('wb-body');
  }, [body]);
  return (
    <div className="wb-tab-root">
      <Board host={desktopHost} projectId={project.id} />
    </div>
  );
}
