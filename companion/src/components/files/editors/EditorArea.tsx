// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files open beside the tree of a project's Files tab: tabs, and a second group at the side where the area is not a
// phone's. A file open in a tab stays open as another one is shown, with what is typed in it.
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EditorTabs } from '@/components/files/editors/EditorTabs';
import { FileView } from '@/components/files/FileView';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { leaveFiles, useUnsavedFiles } from '@/files/drafts/open-files';
import { draftKey } from '@/files/drafts/place';
import { useFileDrafts } from '@/files/drafts/useFileDrafts';
import { activate, asOne, closeTabs, closing, openToSide, tabId, type Editors, type Group, type OpenTab } from '@/files/editors/model';
import { joinPath } from '@/files/model';
import { useLayoutClass } from '@/layout/size';
import { colors } from '@/theme';
import { useFileWindow } from '@/windows/PopOut';

/** Each file on screen has a page of its own, with the memory it takes: those shown last stay, the others open again. */
const MOST_ALIVE = 4;

type Change = (change: (now: Editors) => Editors) => void;
type Props = { editors: Editors; onChange: Change; onReveal: (tab: OpenTab) => void };

const keyOf = ({ root, path }: OpenTab): string => draftKey({ kind: 'project', root, path }, '');

/** The files of a group, the one shown over the others: a file left a moment ago is as it was left. */
function GroupFiles({ group, isFront }: { group: Group; isFront: boolean }) {
  const [alive, setAlive] = useState<readonly string[]>([]);
  const ids = group.tabs.map(tabId);
  const next = [group.active, ...alive.filter((id) => id !== group.active)].filter((id): id is string => id !== null && ids.includes(id)).slice(0, MOST_ALIVE);
  if (next.join() !== alive.join()) setAlive(next);
  return group.tabs
    .filter((tab) => next.includes(tabId(tab)))
    .map((tab) => {
      const isShown = tabId(tab) === group.active;
      return (
        <View key={tabId(tab)} style={isShown ? styles.fill : styles.hidden}>
          <FileView source={{ kind: 'project', root: tab.root, path: tab.path }} line={tab.line} inline isFront={isFront && isShown} />
        </View>
      );
    });
}

export function EditorArea({ editors, onChange, onReveal }: Props) {
  const canSplit = useLayoutClass() !== 'compact';
  const [menu, setMenu] = useState<{ at: number; id: string } | null>(null);
  const openInWindow = useFileWindow();
  const typed = useUnsavedFiles();
  const drafts = useFileDrafts();
  const shown = canSplit ? editors : asOne(editors);
  // With no room for two, both sides are one strip: what is closed or shown there is so in either.
  const inGroups = (at: number): number[] => (canSplit ? [at] : editors.groups.map((_group, i) => i));
  const isUnsaved = (tab: OpenTab) => typed.includes(keyOf(tab)) || drafts.some(({ place }) => 'root' in place && place.root === tab.root && place.relativePath === tab.path);

  const show = (at: number, id: string) =>
    onChange((now) => {
      const side = inGroups(at).find((i) => now.groups[i]?.tabs.some((tab) => tabId(tab) === id));
      return side === undefined ? now : activate(now, side, id);
    });

  /** Closes the tabs that `goes` names, each after what is typed in it is settled; the first one that stays stops it. */
  const close = async (at: number, goes: (tab: OpenTab) => boolean) => {
    const sides = inGroups(at);
    for (const tab of (shown.groups[at]?.tabs ?? []).filter(goes)) {
      // Open at the other side too: nothing of it is left.
      const isElsewhere = editors.groups.some((group, i) => !sides.includes(i) && group.tabs.some((each) => tabId(each) === tabId(tab)));
      if (!isElsewhere && !(await leaveFiles(keyOf(tab)))) return;
      onChange((now) => [...sides].reverse().reduce((left, side) => closeTabs(left, side, closing.this(tabId(tab))), now));
    }
  };

  const menuOf = ({ at, id }: { at: number; id: string }): SheetOption[] => {
    const group = shown.groups[at];
    const tab = group?.tabs.find((each) => tabId(each) === id);
    if (!group || !tab) return [];
    const copy = (text: string) => void Clipboard.setStringAsync(text).catch(() => {});
    const closes = (label: string, goes: (each: OpenTab) => boolean): SheetOption => ({ label, disabled: !group.tabs.some(goes), onPress: () => void close(at, goes) });
    return [
      ...(canSplit ? [{ label: 'Open to the side', onPress: () => onChange((now) => openToSide(now, tab, at)) }] : []),
      ...(openInWindow ? [{ label: 'Open in a window of its own', onPress: () => openInWindow('file', { root: tab.root, path: tab.path }) }] : []),
      { label: 'Show in the tree', onPress: () => onReveal(tab) },
      { label: 'Copy path', onPress: () => copy(joinPath(tab.root, tab.path)) },
      { label: 'Copy relative path', onPress: () => copy(tab.path) },
      closes('Close', closing.this(id)),
      closes('Close others', closing.others(id)),
      closes('Close to the right', closing.right(id, group)),
      closes('Close all', closing.all()),
    ];
  };

  return (
    <View style={styles.area}>
      {shown.groups.map((group, at) => {
        const isFront = at === shown.front;
        return (
          // The first group stays the same view when the second comes or goes.
          <View key={at} style={[styles.group, at > 0 && styles.side]} onTouchStart={isFront ? undefined : () => group.active && show(at, group.active)}>
            <EditorTabs group={group} isFront={isFront && shown.groups.length > 1} isUnsaved={isUnsaved} onShow={(id) => show(at, id)} onClose={(id) => void close(at, closing.this(id))} onMenu={(id) => setMenu({ at, id })} />
            <GroupFiles group={group} isFront={isFront} />
          </View>
        );
      })}
      <Sheet visible={!!menu} title={menu ? menu.id.split('\n')[1] : ''} options={menu ? menuOf(menu) : []} onClose={() => setMenu(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1, flexDirection: 'row' },
  group: { flex: 1, minWidth: 0 },
  side: { borderLeftWidth: 1, borderLeftColor: colors.border },
  fill: { flex: 1 },
  hidden: { display: 'none' },
});
