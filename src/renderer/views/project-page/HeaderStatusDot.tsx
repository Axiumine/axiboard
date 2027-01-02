// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dot beside a project's name in the header of its page or window: what its sessions are doing.
// React draws it, and draws it again when updateProjectStatusDots says the sessions changed (the same
// signal the session rows follow): the helpers leave its element alone, as a dot taken away or added by
// hand under React makes the next draw of the page fail (removeChild) and leaves the header unreadable.
import { useRef } from 'react';
import type { ReactElement } from 'react';
import { useSessionStatusVersion } from '../../state/session-status';
import { htmlElements } from './html-elements';
import { call } from './shell-page';
import type { ShellProject } from './shell-state';

/**
 * `state` is the state of the page's draw ('' for none). Once the sessions changed after the header
 * was put on screen, the dot asks them again at each of its draws, as the page's draw does for it.
 */
export function HeaderStatusDot({ project, state }: Readonly<{ project: ShellProject; state: string }>): ReactElement {
  const version = useSessionStatusVersion();
  const mounted = useRef(version);
  // The tree is loaded again with new objects while the header stays: ask the project as the tree has it now.
  const shown = version === mounted.current ? state : call.groupState(call.projectSessionsAll(call.findTreeProject(project.id) ?? project));
  return <>{shown ? htmlElements(call.stateDot(shown, 'proj-dot--lg')) : null}</>;
}
