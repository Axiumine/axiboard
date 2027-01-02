// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View, type SectionListProps } from 'react-native';

import { usePullRefresh } from '@/components/PullRefresh';
import { SessionActions } from '@/components/SessionActions';
import { SessionRow } from '@/components/SessionRow';
import type { SheetOption } from '@/components/Sheet';
import { SIDE_BACKGROUND } from '@/computer/look';
import { useSessionMemory } from '@/processes/session-memory';
import { useTrackTags } from '@/projects/track-tags';
import { useListUi } from '@/projects/list-ui';
import { shownState, type Session } from '@/sessions/model';
import { previewText, useSessionPreviews } from '@/sessions/previews';
import { useSessionListModel } from '@/sessions/useSessionListModel';
import { emptyLabel, filterChips, folderOf, projectOf, resetFilters, type Card, type ListGroup } from '@/sessions/view';
import { includesClosed } from '@axiboard/shared/session-view-model';
import { ON_COMPUTER } from '@/shell/words';
import { chrome, colors, spacing } from '@/theme';
import { GroupHeader, GroupMenu } from './Groups';
import { ListControls } from './ListControls';

type Item = { kind: 'card'; card: Card } | { kind: 'earlier'; session: Session; parent: string } | { kind: 'older'; groupKey: string; count: number };

type Section = { key: string; group: ListGroup; data: Item[] };
type OnViewable = NonNullable<SectionListProps<Item, Section>['onViewableItemsChanged']>;

const keyOf = (item: Item) => (item.kind === 'card' ? item.card.id : item.kind === 'earlier' ? item.session.sessionId : `older:${item.groupKey}`);

/** The closed session a row shows, if it shows one: its preview is worth asking for. */
const closedIn = (item: Item | undefined): Session | null => (item?.kind === 'earlier' ? item.session : item?.kind === 'card' && !item.card.live ? item.card.session : null);

const VIEWABILITY = { itemVisiblePercentThreshold: 10 };

const toggled = (set: ReadonlySet<string>, key: string): Set<string> => {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
};

/**
 * The desktop's Sessions tab on a phone: the search, "Filter & view" (the
 * desktop's panel, as a sheet), the sort and Re-sort, what is filtered, and the
 * sessions in their groups. With `projectId` it is that project's cards, with
 * the choices of its own and Stop for what runs in it. By default only open
 * sessions are listed; closed ones wait behind "Include closed". Where the
 * screen is wide, the Session Overview page (OverviewPage) shows the same
 * sessions as cards with their terminals.
 */
export function SessionList({
  projectId,
  onShown,
  underField = false,
  by,
  footer,
}: {
  projectId?: string;
  /** The one list's field is over it, and has the search. */
  underField?: boolean;
  /** The groups it always has: By agent. */
  by?: 'agent' | undefined;
  /** What stands after the last session. */
  footer?: ReactElement | null;
  /** Told of the open sessions it shows, in their order. */
  onShown?: (ids: readonly string[]) => void;
}) {
  const model = useSessionListModel(projectId, { underField, by });
  const { update, online, data, applied, search, list, inProject, open, resume, setExpanded, resort } = model;
  const { projects, live, notices, reviewing, launches } = data.facts;

  const [earlierOpen, setEarlierOpen] = useState<ReadonlySet<string>>(() => new Set());
  // With no grouping there are headings too once some are under "Later".
  const grouped = list.groups.some((group) => group.kind !== 'none');
  const sections = useMemo<Section[]>(() => {
    const collapsed = new Set(grouped ? applied.group.collapsed : []);
    return list.groups.map((group) => {
      const items: Item[] = [];
      for (const card of group.cards) {
        items.push({ kind: 'card', card });
        if (earlierOpen.has(card.id)) for (const session of card.earlier) items.push({ kind: 'earlier', session, parent: card.id });
      }
      if (group.older.length) items.push({ kind: 'older', groupKey: group.key, count: group.older.length });
      return { key: group.key, group, data: collapsed.has(group.key) ? [] : items };
    });
  }, [list.groups, grouped, applied.group.collapsed, earlierOpen]);

  const running = useMemo(() => sections.flatMap((s) => s.data.flatMap((item) => (item.kind === 'card' && item.card.live ? [item.card.id] : []))), [sections]);
  useEffect(() => {
    onShown?.(running);
  }, [running, onShown]);

  const [inView, setInView] = useState<Session[]>([]);
  // One function for the list's life: React Native refuses a new one later.
  const [onViewable] = useState((): OnViewable => ({ viewableItems }) => {
    const closed = viewableItems.map((token) => closedIn(token.item as Item | undefined)).filter((s): s is Session => !!s);
    setInView((before) => (before.length === closed.length && before.every((s, i) => s === closed[i]) ? before : closed));
  });
  const previews = useSessionPreviews(inView);
  const memory = useSessionMemory();
  const tracks = useTrackTags();

  const press = useCallback((session: Session) => open(session), [open]);

  const [selected, setSelected] = useState<Session | null>(null);
  const [groupMenu, setGroupMenu] = useState<ListGroup | null>(null);
  const showActions = useCallback((session: Session) => setSelected(session), []);
  const toggleEarlier = useCallback((session: Session) => setEarlierOpen((set) => toggled(set, session.sessionId)), []);
  const { searching, leaveOut } = search;
  const leaveOutRow = useCallback((session: Session) => leaveOut(session.sessionId), [leaveOut]);

  const opened = useListUi((s) => s.selectedSession);
  const here = ON_COMPUTER && !projectId ? opened : null;

  const renderRow = useCallback(
    (session: Session, closed: boolean, earlier: number, inset: boolean) => {
      const id = session.sessionId;
      const folder = folderOf(session, projects).label;
      const project = projectOf(session, projects)?.name;
      return (
        <SessionRow
          session={session}
          state={reviewing?.has(id) ? 'attention' : shownState(id, live[id], notices)}
          onPress={press}
          onLongPress={showActions}
          onLeaveOut={searching && !inset ? leaveOutRow : undefined}
          folder={folder}
          // Not on a project's own list, nor when the groups are projects or it reads as the folder.
          project={inProject || applied.group.by === 'project' || project === folder ? undefined : project}
          ram={memory.get(id)}
          launches={launches}
          track={tracks.get(session.trackId ?? '')}
          hidesAgent={by === 'agent'}
          preview={closed ? previewText(previews, session) : null}
          earlier={earlier}
          earlierOpen={earlierOpen.has(id)}
          onToggleEarlier={toggleEarlier}
          onResume={closed && session.type !== 'terminal' ? resume : undefined}
        />
      );
    },
    [projects, reviewing, live, notices, press, showActions, searching, leaveOutRow, inProject, applied.group.by, by, memory, tracks, launches, previews, earlierOpen, toggleEarlier, resume],
  );

  const renderItem = useCallback(
    ({ item }: { item: Item }) => {
      if (item.kind === 'older') {
        return (
          <Pressable onPress={() => setExpanded((set) => new Set(set).add(item.groupKey))} style={({ pressed }) => [styles.older, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.olderText}>{`+ ${item.count} older`}</Text>
          </Pressable>
        );
      }
      if (item.kind === 'earlier') return <View style={styles.earlier}>{renderRow(item.session, true, 0, true)}</View>;
      const row = renderRow(item.card.session, !item.card.live, item.card.earlier.length, false);
      // On a computer the list stays beside what was opened from it.
      return here === item.card.id ? <View style={styles.here}>{row}</View> : row;
    },
    [renderRow, here, setExpanded],
  );

  const pull = usePullRefresh(async () => {
    await data.refetch();
    resort();
  });

  const chips = filterChips(applied.filters, projects);
  const chosen = selected ? !!live[selected.sessionId] && !live[selected.sessionId].exited : false;
  const rowOptions: SheetOption[] = [];
  if (selected && !chosen && selected.type !== 'terminal') rowOptions.push({ label: 'Resume', onPress: () => resume(selected) });
  if (selected && search.searching) rowOptions.push({ label: 'Leave out of this search', onPress: () => search.leaveOut(selected.sessionId) });

  return (
    <View style={[styles.fill, !projectId && styles.side]}>
      <ListControls model={model} />
      <SectionList
        sections={sections}
        keyExtractor={keyOf}
        renderItem={renderItem}
        renderSectionHeader={({ section }) =>
          grouped ? (
            <GroupHeader
              group={section.group}
              background={projectId ? colors.background : SIDE_BACKGROUND}
              collapsed={applied.group.collapsed.includes(section.group.key)}
              onToggle={() => update({ group: { collapsed: [...toggled(new Set(applied.group.collapsed), section.group.key)] } })}
              onMenu={() => setGroupMenu(section.group)}
            />
          ) : null
        }
        stickySectionHeadersEnabled
        initialNumToRender={20}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABILITY}
        keyboardShouldPersistTaps="handled"
        refreshControl={pull}
        ListFooterComponent={footer ?? undefined}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.empty}>{!online ? '' : data.loading || !data.ready ? 'Loading sessions…' : emptyLabel(applied, search.searching)}</Text>
            {online && data.ready && !search.searching && !includesClosed(applied) ? (
              <Pressable onPress={() => update({ includeClosed: true })} style={styles.emptyAction} accessibilityRole="button">
                <Text style={styles.emptyActionText}>Include closed</Text>
              </Pressable>
            ) : null}
            {online && data.ready && !search.searching && chips.length ? (
              <Pressable onPress={() => update({ filters: resetFilters() })} style={styles.emptyAction} accessibilityRole="button">
                <Text style={styles.emptyActionText}>Reset filters</Text>
              </Pressable>
            ) : null}
          </View>
        }
      />
      <SessionActions session={selected} onClose={() => setSelected(null)} extra={rowOptions} />
      <GroupMenu group={groupMenu} sessions={data.sessions} inProject={inProject} onClose={() => setGroupMenu(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  side: { backgroundColor: SIDE_BACKGROUND },
  // As the desktop marks the session on screen.
  here: { backgroundColor: chrome.list.selected ?? 'rgba(128,136,255,0.16)' },
  pressed: { backgroundColor: chrome.list.pressed ?? colors.surface },
  older: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  olderText: { color: colors.accent, fontSize: 13 },
  earlier: { paddingLeft: spacing.lg },
  emptyBox: { alignItems: 'center', padding: spacing.xl, gap: spacing.md },
  empty: { color: colors.textFaint, textAlign: 'center' },
  emptyAction: { minHeight: 36, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  emptyActionText: { color: colors.accent, fontSize: 15 },
});
