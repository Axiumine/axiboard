// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Several files open at once, as the desktop's editor tabs: a bar of tabs over an editor for each file, so that a file
// keeps its text, cursor and undo while another is shown. The open files are kept over a restart, their unsaved text too.
import { editorTabLabels } from '@axiboard/shared/editor-tabs-model';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { nameText } from '../../ui/plain-text';
import { PreferencesContext } from '../../ui/preferences';
import { Message } from '../../ui/state';
import { Tabs } from '../../ui/tabs';
import type { EditorHandle, InTab } from './editor';
import type { EditorCommand } from './editor-commands';
import { openUntitled } from './editor-new';
import { tabCommands } from './editor-tab-commands';
import { lastUsed, refOf, tabOf, type Tab } from './editor-tabs';
import { saveAs } from './editor-untitled';
import { OpenedFile } from './editor-view';
import { useEditorTabs, type EditorTabs } from './use-editor-tabs';

/** An untitled file saved under a name: its tab is now that file's. */
async function saveUntitled(tabs: EditorTabs, tab: Tab, { content, discard }: { content: string; discard: () => void }): Promise<boolean> {
  const { link, dialogs } = tabs.closing;
  const target = await saveAs({ link, dialogs }, tab.path, content);
  if (target === null) return false;
  // The text is in the new file: its copy under the passing name goes with the editor.
  discard();
  const saved = { ...tabOf({ filePath: target, anyPath: true }), pinned: tab.pinned, used: tab.used };
  tabs.named.add(target);
  tabs.change((all) => all.map((one) => (one.path === tab.path ? saved : one)).filter((one, at, list) => list.findIndex((other) => other.path === one.path) === at));
  tabs.front(saved);
  dialogs.notice('Saved');
  return true;
}

interface TabEditorProps {
  readonly tabs: EditorTabs;
  readonly tab: Tab;
  readonly commands: readonly EditorCommand[];
  readonly shown: boolean;
  readonly focused: boolean;
  readonly about: ViewTarget;
}

/** What the editor of one tab is told to ask the tabs. */
function inTab(tabs: EditorTabs, tab: Tab, commands: readonly EditorCommand[], register: InTab['register']): InTab {
  return {
    register,
    commands,
    jumping: tabs.jumping,
    said: (dirty, unkept) => tabs.dirty.say(tab.path, dirty, unkept),
    ...(tab.untitled ? { saveAs: (content: string, discard: () => void) => saveUntitled(tabs, tab, { content, discard }) } : {}),
  };
}

function TabEditor({ tabs, tab, commands, shown, focused, about }: Readonly<TabEditorProps>): ReactNode {
  // Read once: the file and where it was left, whatever the tab says later.
  const [file] = useState(() => refOf(tab));
  const [start] = useState(() => ({ line: tab.line ?? 0, column: tab.column ?? 0 }));
  // The same while the editor is there: it registers once.
  const [register] = useState(() => (handle: EditorHandle) => tabs.register(tab.path, handle));
  const asked = tabs.asked?.path === tab.path ? tabs.asked : null;
  const place = asked?.line ? asked : start;
  // A tab brought back whose file is gone goes without a word; one asked for says so.
  const onGone = tabs.named.has(tab.path) ? undefined : () => tabs.remove(new Set([tab.path]));
  return (
    <box visible={shown} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <OpenedFile file={file} focused={focused && shown} about={about} line={place.line} column={place.column} create={tab.untitled === true || asked?.create === true} tab={inTab(tabs, tab, commands, register)} onGone={onGone} />
    </box>
  );
}

/** The paths whose editors are drawn: each one shown since the view came up. */
function useVisited(active: string | undefined): ReadonlySet<string> {
  const [visited, setVisited] = useState<ReadonlySet<string>>(new Set());
  const all = useMemo(() => (active === undefined || visited.has(active) ? visited : new Set([...visited, active])), [active, visited]);
  useEffect(() => {
    if (all !== visited) setVisited(all);
  }, [all, visited]);
  return all;
}

function titlesOf(tabs: EditorTabs): { id: string; title: string }[] {
  const labels = editorTabLabels(tabs.tabs.map((tab) => ({ filePath: tab.path })));
  return tabs.tabs.map((tab, at) => {
    const marks = `${tabs.dirty.isDirty(tab) ? '● ' : ''}${tab.pinned ? '★ ' : ''}`;
    return { id: tab.path, title: nameText(`${marks}${String(labels[at])}${tabs.dirty.isUnkept(tab) ? ' (no copy)' : ''}`) };
  });
}

/** The tabs' keys while no editor takes them, as for a picture or with no file open. */
function useTabKeys(focused: boolean, commands: readonly EditorCommand[]): void {
  useKeys(
    focused,
    commands.flatMap(({ keys = [], run }) => keys.map((key) => ({ key, run }))),
  );
}

function NoFile({ focused }: Readonly<{ focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  useKeys(focused, [{ key: 'escape', label: 'close', run: () => navigation.close() }]);
  return <Message text="Choose a file in Files." />;
}

/** The commands of the tabs, and the new untitled file of the folder on screen. */
function useTabCommands(tabs: EditorTabs, target: ViewTarget): EditorCommand[] {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  const copy = useCopy();
  const untitled = (): void => {
    const active = lastUsed(tabs.now());
    const folder = target.folder ?? (active ? dirname(active.path) : homedir());
    openUntitled({ link, navigation, preferences }, target, folder).catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
  };
  return tabCommands({ tabs, target, navigation, copy, untitled });
}

export function EditorTabsView({ target, focused }: ViewProps): ReactNode {
  const tabs = useEditorTabs(target);
  const commands = useTabCommands(tabs, target);
  const active = tabs.ready ? tabs.active : undefined;
  const visited = useVisited(active?.path);
  const editing = active !== undefined && tabs.handles.has(active.path);
  useTabKeys(focused && !editing, commands);
  if (!tabs.ready) return <Message text="Loading…" />;
  if (!active) return <NoFile focused={focused} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Tabs tabs={titlesOf(tabs)} active={active.path} onChange={(path) => tabs.tabs.filter((tab) => tab.path === path).forEach(tabs.show)} />
      {tabs.tabs
        .filter((tab) => visited.has(tab.path))
        .map((tab) => (
          <TabEditor key={tab.path} tabs={tabs} tab={tab} commands={commands} shown={tab === active} focused={focused} about={target} />
        ))}
    </box>
  );
}
