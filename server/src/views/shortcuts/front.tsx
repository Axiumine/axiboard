// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's commands that no one view has, offered over whatever is on screen: its pages and the project tabs, new
// sessions where the user is, and the app's own. Each runs on what is in front as it runs, and says on what.
import { useCommands } from '../../ui/command-registry';
import type { FrontProps, ViewTarget } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import type { Command } from '../../ui/palette-model';
import { PLACES } from '../../ui/place-commands';
import type { LiveSessions } from '../../ui/live-sessions';
import { useAppCommands } from './app-commands';
import { useStartCommands } from './starting';

/** Those of a project only with one in front; each only where the computer can show its page. */
function usePlaceCommands(target: ViewTarget, data: LiveSessions): Command[] {
  const { link, navigation } = useShell();
  const project = data.projects.find((one) => one.id === target.projectId);
  return PLACES.filter(({ needs, ofProject }) => (!needs || link.has(needs)) && (!ofProject || !!project)).map(({ id, label, group, view, focusOn, ofProject }) => {
    const at = ofProject && project ? { projectId: project.id } : {};
    return {
      id,
      label,
      group: ofProject && project ? `${group} · ${project.name}` : group,
      // A new object each time: the view does what it asks once for each (ui/orders.ts).
      run: () => navigation.open(view, { ...at, ...(focusOn ? { focusOn: { ...focusOn } } : {}) }),
    };
  });
}

export function EverydayFront({ target, data, viewId }: FrontProps): null {
  const places = usePlaceCommands(target, data);
  const starting = useStartCommands(target, data, viewId);
  const app = useAppCommands(target, data);
  useCommands([...starting, ...places, ...app]);
  return null;
}
