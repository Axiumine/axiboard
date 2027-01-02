// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of the session map: the ones that the session, its project, an agent and a file have in the rest of the app, with
// the ways to open from the map over them.
import type { MapNode } from '../../../../shared/src/session-map/types';
import { sessionMap } from '../../app/shell/state';
import { showContextMenu } from '../../ui/context-menu';
import type { MenuEntry, MenuPosition } from '../../ui/context-menu';
import { ICONS, PICONS } from '../../ui/icons';
import { agentMenuItems } from '../agent-profiles/agent-page-menu';
import { relativeIn } from '../files-common/paths';
import { explorerMenuItems } from '../project-files/files-menu';
import { projectHelpers } from '../projects/helpers-island';
import { projectMenuItems, sessionMenuItems } from '../projects/menus-items';
import { folderOfFile, goTo, openBeside, openInWindow, opensBeside, targetOf } from './map-open';

/** What the three buttons of a card's details say, and the first rows of its menu. */
export interface WayToOpen {
  key: 'window' | 'beside' | 'go';
  label: string;
  /** In the menu, where the button's short word says too little. */
  long: string;
  icon: string;
  title: string;
  run: (node: MapNode) => void;
}

const WAYS: readonly WayToOpen[] = [
  { key: 'window', label: 'New window', long: 'Open in a new window', icon: ICONS.popOut(14), title: 'The whole project in a window of its own, already here', run: openInWindow },
  { key: 'beside', label: 'Beside the map', long: 'Open beside the map', icon: PICONS.panel(14), title: 'The same page, without leaving the map', run: openBeside },
  { key: 'go', label: 'Go to it', long: 'Go to it', icon: PICONS.link(14), title: 'Leaves the map and goes where it is', run: goTo },
];

/** The ways that there are for a card: what is left out of a session's files has its list of changes alone, and a file that is in no project a window. */
export function waysToOpen(node: MapNode): WayToOpen[] {
  const target = targetOf(node);
  if (target.kind === 'changes') return WAYS.filter(({ key }) => key === 'go');
  if (opensBeside(target)) return [...WAYS];
  return WAYS.filter(({ key }) => key === 'window' || (key === 'go' && target.kind !== 'file'));
}

function fileItems({ owner }: MapNode, path: string): MenuEntry[] {
  const folder = folderOfFile(owner.id, path);
  if (!folder) return [{ label: 'Copy path', onClick: () => window.api.writeClipboard(path) }];
  const { project, root } = folder;
  const relativePath = relativeIn(root, path);
  return explorerMenuItems(project, root, { name: path.slice(path.lastIndexOf('/') + 1), relativePath, type: 'file' });
}

/** The menu that the thing itself has elsewhere. */
function ownItems(node: MapNode): MenuEntry[] {
  if (node.kind === 'session') {
    const session = sessionMap().get(node.id);
    return session ? sessionMenuItems(session) : [];
  }
  if (node.kind === 'question') return agentMenuItems(node.question.agent.id);
  const { kind, place } = node.thing;
  if (kind === 'page') return [{ label: 'Copy the address', icon: PICONS.link(14), onClick: () => window.api.writeClipboard(place) }];
  return kind === 'more' ? [] : fileItems(node, place);
}

export function cardMenu(node: MapNode): MenuEntry[] {
  const ways = waysToOpen(node).map(({ long, icon, run }): MenuEntry => ({ label: long, icon, onClick: () => run(node) }));
  const own = ownItems(node);
  return own.length ? [...ways, { sep: true }, ...own] : ways;
}

export function showCardMenu(node: MapNode, at: MenuPosition): void {
  showContextMenu(cardMenu(node), at);
}

/** The menu of the part of the map under the pointer: an agent, a project, or a card. */
export function showMenuAt(element: Element, at: MenuPosition, nodeOf: (id: string) => MapNode | undefined): boolean {
  const named = (name: string): string | undefined => element.closest<HTMLElement>(`[data-${name}]`)?.dataset[name];
  const itemsOf = (): MenuEntry[] => {
    const agent = named('agent');
    if (agent) return agentMenuItems(agent);
    const project = projectHelpers().findTreeProject(named('project'));
    if (project) return projectMenuItems(project);
    const node = nodeOf(named('card') ?? '');
    return node ? cardMenu(node) : [];
  };
  const items = itemsOf();
  if (items.length) showContextMenu(items, at);
  return items.length > 0;
}
