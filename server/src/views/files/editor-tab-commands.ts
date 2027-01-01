// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a tab can be told, as the desktop's menu of a tab and its keys: close (it, the others, those to the right, the
// saved ones, all), pin, copy its path, show it in the tree, the tabs beside it, the files open, back and forward.
import { editorTabsToClose } from '@axiboard/shared/editor-tabs-model';
import { basename } from 'node:path';
import type { Navigation, ViewTarget } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { closeAllTabs, closeTabs } from './editor-close';
import type { EditorCommand } from './editor-commands';
import { lastUsed, pinTab, type Tab } from './editor-tabs';
import type { EditorTabs } from './use-editor-tabs';

interface TabCommandsOn {
  readonly tabs: EditorTabs;
  readonly target: ViewTarget;
  readonly navigation: Pick<Navigation, 'open'>;
  readonly copy: (text: string) => unknown;
  readonly untitled: () => void;
}

const command = (id: string, title: string, run: () => void, key?: string): EditorCommand => ({ id, title, run, ...(key === undefined ? {} : { keys: [key] }) });

function closingCommands({ tabs }: TabCommandsOn, active: Tab): EditorCommand[] {
  const { closing, dirty } = tabs;
  const several = (id: string, title: string, action: string): EditorCommand[] => {
    const targets = editorTabsToClose(tabs.tabs, action, active, dirty.isDirty);
    return targets.length ? [command(id, title, () => void closeTabs(closing, targets))] : [];
  };
  return [
    command('close', 'Close', () => void closeTabs(closing, [active]), 'alt+w'),
    ...several('close-others', 'Close Others', 'others'),
    ...several('close-right', 'Close to the Right', 'right'),
    ...several('close-saved', 'Close Saved', 'saved'),
    command('close-all', 'Close All…', () => void closeAllTabs(closing, tabs.tabs)),
  ];
}

function fileCommands({ tabs, target, navigation, copy }: TabCommandsOn, active: Tab): EditorCommand[] {
  const { root, rel, path, pinned } = active;
  const { projectId } = target;
  const inProject = root !== undefined && rel !== undefined;
  return [
    command(
      'pin',
      pinned ? 'Unpin' : 'Pin',
      () => {
        tabs.change((all) => pinTab(all, path, !pinned));
      },
      'alt+p',
    ),
    command('copy-path', 'Copy Path', () => {
      copy(path);
    }),
    ...(inProject
      ? [
          command('copy-relative', 'Copy Relative Path', () => {
            copy(rel);
          }),
        ]
      : []),
    ...(inProject && projectId !== undefined ? [command('reveal', 'Reveal in Explorer View', () => navigation.open('files.tree', { projectId, folder: root, focusOn: { path: rel } }))] : []),
  ];
}

/** The tab a step away, around the ends. */
function beside(tabs: EditorTabs, by: number): void {
  const at = tabs.tabs.findIndex((tab) => tab === lastUsed(tabs.tabs));
  const next = (at + by + tabs.tabs.length) % tabs.tabs.length;
  tabs.tabs.filter((_, place) => place === next).forEach(tabs.show);
}

/** The open files, the ones used last first: Enter on the one before is the switch back. */
async function switcher(tabs: EditorTabs): Promise<void> {
  const used = tabs.tabs.toSorted((a, b) => b.used - a.used);
  const picked = await tabs.closing.dialogs.pick({
    title: 'Open files',
    choices: used.map((tab) => ({ id: tab.path, title: plainText(basename(tab.path)), detail: plainText(tab.rel ?? tab.path) })),
    initial: String(
      used
        .slice(0, 2)
        .map((tab) => tab.path)
        .at(-1),
    ),
  });
  const tab = used.find((one) => one.path === picked);
  if (tab) tabs.show(tab);
}

function movingCommands({ tabs }: TabCommandsOn): EditorCommand[] {
  const several = tabs.tabs.length > 1;
  return [
    ...(several ? [command('next-tab', 'Next Tab', () => beside(tabs, 1), 'ctrl+pagedown'), command('previous-tab', 'Previous Tab', () => beside(tabs, -1), 'ctrl+pageup')] : []),
    command('open-files', 'Open Files…', () => void switcher(tabs), 'alt+o'),
    command('go-back', 'Go Back', () => tabs.step(-1), 'alt+-'),
    command('go-forward', 'Go Forward', () => tabs.step(1), 'alt+='),
  ];
}

export function tabCommands(on: TabCommandsOn): EditorCommand[] {
  const active = on.tabs.active;
  const untitled = command('new-untitled', 'New Untitled File', on.untitled, 'alt+n');
  if (!active) return [untitled];
  return [...closingCommands(on, active), ...fileCommands(on, active), ...movingCommands(on), untitled];
}
