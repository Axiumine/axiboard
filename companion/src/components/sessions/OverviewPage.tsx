// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, SectionList, StyleSheet, Text, View, type LayoutChangeEvent, type SectionListProps } from 'react-native';

import { AboveKeyboard } from '@/components/composer/AboveKeyboard';
import { FAB_ROOM } from '@/components/page/fab';
import { usePullRefresh } from '@/components/PullRefresh';
import { SessionActions } from '@/components/SessionActions';
import type { SheetOption } from '@/components/Sheet';
import { TerminalView } from '@/components/TerminalView';
import { SIDE_BACKGROUND } from '@/computer/look';
import { groupOptions } from '@/sessions/archive-many';
import { shownState, sessionTitle, type Session } from '@/sessions/model';
import { NO_CHOICE, overviewShape, parseOverviewView, sharedLength, useOverviewView } from '@/sessions/overview-view';
import { loadPrefs } from '@/store/prefs';
import { attachedIds, CARD_GAP, columnsFor, rowsOf } from '@/sessions/overview-layout';
import { previewText, useSessionPreviews } from '@/sessions/previews';
import { askToStopOne } from '@/sessions/stop';
import { useWholeCard } from '@/sessions/turn';
import { useSessionListModel } from '@/sessions/useSessionListModel';
import { emptyLabel, filterChips, folderOf, projectOf, resetFilters, type Card, type ListGroup } from '@/sessions/view';
import { includesClosed } from '@axiboard/shared/session-view-model';
import { colors, spacing } from '@/theme';
import { GroupHeader, GroupMenu } from './Groups';
import { ListControls } from './ListControls';
import { OlderRow } from './OlderRow';
import { OverviewCard } from './OverviewCard';
import { OverviewColumns } from './OverviewColumns';
import { OverviewHeader } from './OverviewHeader';
import { OverviewViewButton } from './OverviewViewButton';
import { useStateChips } from './StateChips';

type Item = { kind: 'row'; key: string; cards: Card[] } | { kind: 'older'; groupKey: string; cards: Card[] };

type Section = { key: string; group: ListGroup; data: Item[] };
type OnViewable = NonNullable<SectionListProps<Item, Section>['onViewableItemsChanged']>;

const keyOf = (item: Item) => (item.kind === 'row' ? item.key : `older:${item.groupKey}`);
/** What the page keeps for its title and search, above the cards. */
const TOOLBAR_ROOM = 96;
const VIEWABILITY = { itemVisiblePercentThreshold: 10 };

const toggled = (set: ReadonlySet<string>, key: string): Set<string> => {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
};

/**
 * The desktop's Session Overview on a wide screen: every open session as a
 * card with its live terminal, the closed ones (when asked for) as light cards,
 * under the same search, filters, sort and groups as the Sessions list, which
 * shares its choices. With `projectId` it is that project's cards. A card's
 * Maximize gives its terminal the whole page.
 */
export function OverviewPage({
  projectId,
  beside = false,
  byChips = false,
  controls = true,
  onShown,
  onWhole,
}: {
  projectId?: string;
  /** The page of the workspace beside a sidebar: a title and New session over its toolbar. */
  beside?: boolean;
  /** The phone's Terminals: a chip for each thing a session does, over the cards. */
  byChips?: boolean;
  /** The search, the sort and "Filter & view" over them. */
  controls?: boolean;
  /** Told of the open sessions it shows, in their order. */
  onShown?: (ids: readonly string[]) => void;
  /** Told when a terminal takes the whole page, and when it gives it back. */
  onWhole?: (whole: boolean) => void;
}) {
  const model = useSessionListModel(projectId);
  const { update, online, data, applied, search, list, inProject, open, resume, setExpanded, resort } = model;
  const { projects, live, notices, reviewing } = data.facts;

  const [page, setPage] = useState({ width: 0, height: 0 });
  const saved = useOverviewView((s) => s.view);
  const view = useMemo(() => saved ?? parseOverviewView(loadPrefs().overviewView), [saved]);
  const inner = page.width - 2 * spacing.lg;
  // A phone has one card under another, whatever was chosen on a wider screen.
  const wide = columnsFor(inner) > 1;
  const { columns, width: size, cardHeight } = overviewShape(wide ? view : NO_CHOICE, inner, page.height - TOOLBAR_ROOM);
  const carousels = wide && view.carousels;
  const down = carousels && view.axis === 'down';
  const onLayout = useCallback(({ nativeEvent: { layout } }: LayoutChangeEvent) => setPage({ width: layout.width, height: layout.height }), []);

  const byState = useStateChips(list.groups, data.facts);
  const groups = byChips ? byState.shown : list.groups;
  // With no grouping there are headings too once some are under "Later".
  const grouped = list.groups.some((group) => group.kind !== 'none');
  const sections = useMemo<Section[]>(() => {
    const collapsed = new Set(grouped ? applied.group.collapsed : []);
    return groups.map((group) => {
      const rows: Item[] = rowsOf(group.cards, carousels ? group.cards.length || 1 : columns).map((cards) => ({ kind: 'row', key: cards.map((c) => c.id).join('|'), cards }));
      if (group.older.length) rows.push({ kind: 'older', groupKey: group.key, cards: group.older });
      return { key: group.key, group, data: collapsed.has(group.key) ? [] : rows };
    });
  }, [groups, grouped, applied.group.collapsed, columns, carousels]);

  // The live cards in page order, and every card on screen (one resumed in place is live without a scroll):
  // only the live ones on screen show their terminal.
  const order = useMemo(() => sections.flatMap((s) => s.data.flatMap((item) => (item.kind === 'row' ? item.cards.filter((c) => c.live).map((c) => c.id) : []))), [sections]);
  useEffect(() => {
    onShown?.(order);
  }, [order, onShown]);
  const [inView, setInView] = useState<ReadonlySet<string>>(() => new Set());
  const showInView = useCallback((ids: ReadonlySet<string>) => setInView((before) => (before.size === ids.size && [...ids].every((id) => before.has(id)) ? before : ids)), []);
  // One function for the list's life: React Native refuses a new one later.
  const [onViewable] = useState((): OnViewable => ({ viewableItems }) => {
    const ids = new Set<string>();
    for (const token of viewableItems) {
      const item = token.item as Item | undefined;
      if (item?.kind === 'row') for (const card of item.cards) ids.add(card.id);
    }
    showInView(ids);
  });
  const attached = useMemo(() => attachedIds(order, inView), [order, inView]);

  const closedCards = useMemo(() => sections.flatMap((s) => s.data.flatMap((item) => (item.kind === 'row' ? item.cards.filter((c) => !c.live).map((c) => c.session) : []))), [sections]);
  const previews = useSessionPreviews(closedCards);

  const [selected, setSelected] = useState<Session | null>(null);
  const [groupMenu, setGroupMenu] = useState<ListGroup | null>(null);
  const [maximized, setMaximized] = useWholeCard(projectId ?? '');
  const whole = !!maximized;
  useEffect(() => {
    onWhole?.(whole);
  }, [whole, onWhole]);
  const showActions = useCallback((session: Session) => setSelected(session), []);
  const press = useCallback((session: Session) => open(session), [open]);
  const maximize = useCallback((session: Session) => setMaximized(session), [setMaximized]);
  // Resumed where it is: the card gets its terminal, and the page stays.
  const resumable = useCallback(
    (session: Session) => {
      void resume(session, true);
    },
    [resume],
  );

  const pull = usePullRefresh(async () => {
    await data.refetch();
    resort();
  });

  const renderCard = useCallback(
    (card: Card, width: number, height: number) => {
      const session = card.session;
      const folder = folderOf(session, projects).label;
      const project = projectOf(session, projects)?.name;
      return (
        <OverviewCard
          key={card.id}
          session={session}
          state={reviewing?.has(session.sessionId) ? 'attention' : shownState(session.sessionId, live[session.sessionId], notices)}
          live={card.live}
          width={width}
          height={height}
          attach={attached.has(card.id)}
          folder={folder}
          project={inProject || applied.group.by === 'project' || project === folder ? undefined : project}
          preview={card.live ? null : previewText(previews, session)}
          earlier={card.earlier.length}
          onOpen={press}
          onMaximize={maximize}
          onMore={showActions}
          onStop={askToStopOne}
          onResume={!card.live && session.type !== 'terminal' ? resumable : undefined}
        />
      );
    },
    [projects, reviewing, live, notices, attached, inProject, applied.group.by, previews, press, maximize, showActions, resumable],
  );

  const renderOlder = useCallback((groupKey: string, cards: readonly Card[]) => <OlderRow cards={cards} inset={false} onShow={() => setExpanded((set) => new Set(set).add(groupKey))} />, [setExpanded]);

  const renderItem = useCallback(
    ({ item }: { item: Item }) => {
      if (item.kind === 'older') return renderOlder(item.groupKey, item.cards);
      const width = carousels && view.fit ? sharedLength(inner, item.cards.length, 'across') : size;
      const cards = item.cards.map((card) => renderCard(card, width, cardHeight));
      return carousels ? (
        <ScrollView horizontal contentContainerStyle={styles.row}>
          {cards}
        </ScrollView>
      ) : (
        <View style={styles.row}>{cards}</View>
      );
    },
    [renderCard, renderOlder, size, cardHeight, carousels, view.fit, inner],
  );
  const renderInColumn = useCallback((card: Card, height: number) => renderCard(card, size, height), [renderCard, size]);

  const chips = filterChips(applied.filters, projects);
  const running = selected ? !!live[selected.sessionId] && !live[selected.sessionId].exited : false;
  const rowOptions: SheetOption[] = [];
  if (selected && !running && selected.type !== 'terminal') rowOptions.push({ label: 'Resume', onPress: () => resumable(selected) });
  if (selected && search.searching) rowOptions.push({ label: 'Leave out of this search', onPress: () => search.leaveOut(selected.sessionId) });
  const background = projectId ? colors.background : SIDE_BACKGROUND;

  if (maximized) {
    return (
      <AboveKeyboard style={styles.fill}>
        <View style={styles.maximizedBar}>
          <Text style={styles.maximizedTitle} numberOfLines={1}>
            {sessionTitle(maximized)}
          </Text>
          <Pressable onPress={() => setMaximized(null)} style={({ pressed }) => [styles.restore, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Back to the cards">
            <Ionicons name="contract-outline" size={16} color={colors.textDim} />
            <Text style={styles.restoreText}>Restore</Text>
          </Pressable>
        </View>
        {/* The Sessions tab has the connection's banner above its page. */}
        <TerminalView sessionId={maximized.sessionId} cwd={maximized.projectPath} underBanner={!projectId} />
      </AboveKeyboard>
    );
  }

  const heading = (group: ListGroup) => (grouped ? <GroupHeader group={group} background={background} collapsed={applied.group.collapsed.includes(group.key)} onToggle={() => update({ group: { collapsed: [...toggled(new Set(applied.group.collapsed), group.key)] } })} onMenu={() => setGroupMenu(group)} /> : null);
  const columnOf = (key: string, group: ListGroup, items: readonly Item[]) => ({
    key,
    header: heading(group),
    cards: items.flatMap((item) => (item.kind === 'row' ? item.cards : [])),
    footer: items.map((item) => (item.kind === 'older' ? <View key={keyOf(item)}>{renderOlder(item.groupKey, item.cards)}</View> : null)),
  });
  const empty = (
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
  );

  return (
    <View style={styles.fill} onLayout={onLayout}>
      {byChips ? byState.chips : null}
      {beside ? <OverviewHeader model={model} shown={order} view={wide ? <OverviewViewButton /> : null} /> : null}
      {beside || controls || search.searching ? <ListControls model={model} hideSummary={beside} /> : null}
      {!beside && wide ? (
        <View style={styles.viewRow}>
          <OverviewViewButton />
        </View>
      ) : null}
      {down && sections.length ? (
        <OverviewColumns columns={sections.map(({ key, group, data: items }) => columnOf(key, group, items))} width={size} cardHeight={cardHeight} fit={view.fit} renderCard={renderInColumn} onInView={showInView} refreshControl={pull} />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={keyOf}
          renderItem={renderItem}
          renderSectionHeader={({ section }) => heading(section.group)}
          stickySectionHeadersEnabled
          contentContainerStyle={[styles.content, byChips && { paddingBottom: FAB_ROOM }]}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={VIEWABILITY}
          keyboardShouldPersistTaps="handled"
          refreshControl={pull}
          ListEmptyComponent={empty}
        />
      )}
      <SessionActions session={selected} onClose={() => setSelected(null)} extra={rowOptions} trailing={groupOptions(list.groups, selected)} />
      <GroupMenu group={groupMenu} sessions={data.sessions} inProject={inProject} onClose={() => setGroupMenu(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  row: { flexDirection: 'row', gap: CARD_GAP, marginBottom: CARD_GAP },
  viewRow: { alignItems: 'flex-end', paddingHorizontal: spacing.lg },
  pressed: { backgroundColor: colors.raised },
  maximizedBar: { height: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  maximizedTitle: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
  restore: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: spacing.md, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  restoreText: { color: colors.textDim, fontSize: 13 },
  emptyBox: { alignItems: 'center', padding: spacing.xl, gap: spacing.md },
  empty: { color: colors.textFaint, textAlign: 'center' },
  emptyAction: { minHeight: 36, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  emptyActionText: { color: colors.accent, fontSize: 15 },
});
