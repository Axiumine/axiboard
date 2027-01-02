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

/**
 * Those of a project only with one in front, each only where the computer can show its page. "New squad" is of the
 * project where the user is.
 */
function usePlaceCommands(target: ViewTarget, data: LiveSessions, where: ViewTarget): Command[] {
  const { link, navigation } = useShell();
  return PLACES.filter(({ needs }) => !needs || link.has(needs)).flatMap(({ id, label, group, view, focusOn, ofProject }): Command[] => {
    const { projectId } = id === 'new-squad' ? where : target;
    const project = ofProject ? data.projects.find((one) => one.id === projectId) : undefined;
    if (ofProject && !project) return [];
    const at = project ? { projectId: project.id } : {};
    // A new object each time: the view does what it asks once for each (ui/orders.ts).
    const run = (): void => navigation.open(view, { ...at, ...(focusOn ? { focusOn: { ...focusOn } } : {}) });
    return [{ id, label, group: project ? `${group} · ${project.name}` : group, run }];
  });
}

export function EverydayFront({ target, data, viewId, where = target }: FrontProps): null {
  const places = usePlaceCommands(target, data, where);
  const starting = useStartCommands(target, data, viewId, where);
  const app = useAppCommands(target, data);
  useCommands([...starting, ...places, ...app]);
  return null;
}
