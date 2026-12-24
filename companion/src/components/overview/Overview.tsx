// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ScreenKeyboardSpacer } from '@/components/composer/ScreenKeyboardSpacer';
import { StartSheet, type StartRequest } from '@/components/project/StartSheet';
import { useTabScroll } from '@/components/project/useTabScroll';
import { usePullRefresh } from '@/components/PullRefresh';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { buildKeyOf, itemKeyOf } from '@/factory/mark-model';
import { useFactoryMarks } from '@/factory/mark-queries';
import { useScreenShown } from '@/layout/shown';
import { useAreaWidth, useTextScale } from '@/layout/size';
import type { OverviewPage } from '@/overview/action-run';
import { runAction } from '@/overview/actions';
import { CardScaleContext, cardScaleFor, GAP, useCardScale } from '@/overview/fit';
import { framesOf, heightOfAll, type CardFrame } from '@/overview/frames';
import { useLayout } from '@/overview/layout-queries';
import { useNow } from '@/overview/now';
import { useOnScreen, type Sight } from '@/overview/on-screen';
import { refreshSources, useSources } from '@/overview/queries';
import type { Project } from '@/projects/model';
import { ProjectSessionContext, useOpenSession } from '@/projects/open-session';
import type { ProjectTab } from '@/projects/tabs';
import { ON_COMPUTER } from '@/shell/words';
import { useAppActive } from '@/terminal/app-active';
import { colors, spacing } from '@/theme';
import { CATALOG, type WidgetId } from '@axiboard/shared/overview/catalog';
import { cellsOf } from '@axiboard/shared/overview/cells';
import { isWidgetId, knownWidgets } from '@axiboard/shared/overview/layout';
import { shapeFor } from '@axiboard/shared/overview/phone-layout';
import { sourcesOf, viewOf, WIDGETS } from '@axiboard/shared/overview/registry';
import type { Placed } from '@axiboard/shared/overview/types';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import { ActionButton, type RunAction } from './bodies/parts';
import { FieldName } from './bodies/TodoField';
import { Later } from './Later';
import { OWN } from './own';
import { WidgetCard } from './WidgetCard';

// A project's Overview: its widgets, where its layout puts them, or in two columns or one where there is no room for the
// grid. It reads its layout (overview/layout-queries.ts) and the sources of the widgets on screen (overview/queries.ts) by
// itself, while its tab is the one in view.

const NO_ITEMS: readonly Placed[] = [];

const told = new Set<string>();

/** A widget that fails, fails at every draw: the log hears of each error once. */
function reportOnce(id: WidgetId, error: unknown): void {
  const key = `${id}: ${String(error)}`;
  if (told.has(key)) return;
  told.add(key);
  console.warn(`The widget ${id} of the Overview failed`, error);
}

type WidgetProps = {
  id: WidgetId;
  frame: CardFrame;
  project: Project;
  sources: WidgetInput['sources'];
  now: number;
  sight: Sight;
  /** Runs an action of the widget `id`. */
  run: (id: WidgetId, ...what: Parameters<RunAction>) => Promise<boolean>;
};

function WidgetView({ id, frame, project, sources, now, sight, run }: WidgetProps) {
  const { h, grows, left, top, width, height } = frame;
  const scale = useCardScale();
  const onAction: RunAction = (action, from) => run(id, action, from);
  const Own = OWN[id];
  return (
    <FieldName value={`${project.id}:${id}`}>
      <WidgetCard
        def={WIDGETS[id] ?? CATALOG[id]}
        view={viewOf(id, { sources, now }, reportOnce)}
        h={h}
        grows={grows}
        width={width}
        style={top === undefined ? null : { position: 'absolute', left, top, height }}
        now={now}
        own={Own && ((room, inside) => <Own project={project} sources={sources} now={now} room={room} width={inside} scale={scale} onAction={onAction} />)}
        onHeight={(measured) => sight.measured(id, measured)}
        onAction={onAction}
      />
    </FieldName>
  );
}

/** Drawn again when it moved, its project changed, time went by, or one of its own sources did. */
const Widget = memo(WidgetView, (a, b) =>
  a.frame === b.frame && a.project === b.project && a.now === b.now && a.sight === b.sight && sourcesOf(a.id).every((name) => a.sources[name] === b.sources[name]));

/** What the project has of the layout; and why, when it could not be read. */
function Instead({ message, isEmpty, onAgain }: { message: string | null; isEmpty: boolean; onAgain: () => Promise<unknown> }) {
  if (isEmpty) return <View style={styles.instead}><Text style={styles.insteadTitle}>This Overview has no widgets</Text></View>;
  if (message === null) return null;
  return (
    <View style={styles.instead} aria-live="polite">
      <Text style={styles.insteadTitle}>Could not read the layout of the Overview</Text>
      <Text style={styles.insteadText}>{message}</Text>
      <ActionButton boxed text="Try again" action={{ op: 'read-again', sources: [] }} onAction={() => onAgain().then(() => true)} />
    </View>
  );
}

/** Runs the actions of the widgets on this page, with the sheet that some of them open. */
function useActions(project: Project, tabs: readonly ProjectTab[], selectTab: (tab: ProjectTab) => void): { run: WidgetProps['run']; sheet: ReactElement } {
  const [start, setStart] = useState<StartRequest | null>(null);
  const [choice, setChoice] = useState<{ title: string; options: SheetOption[] } | null>(null);
  const factory = useFactoryMarks(project.id);
  const openSession = useOpenSession();
  const hasSessions = useContext(ProjectSessionContext) !== null;
  const page: OverviewPage = {
    project, tabs, openSession, selectTab, hasSessions,
    choose: (title, options) => setChoice({ title, options }),
    start: (request, id) => setStart({ ...request, factoryKey: buildKeyOf(factory, itemKeyOf(request.planItem.file === 'plan' ? 'plan' : 'todo', id)) }),
  };
  // What is pressed finds the page as it is then: the widgets are not drawn again for it.
  const latest = useRef(page);
  useEffect(() => { latest.current = page; });
  const run = useCallback<WidgetProps['run']>((id, action, from) => runAction(latest.current, action, { ...from, sources: sourcesOf(id) }), []);
  const sheets = (
    <>
      <StartSheet project={project} start={start} onClose={() => setStart(null)} />
      <Sheet visible={choice !== null} title={choice?.title ?? ''} options={choice?.options ?? []} onClose={() => setChoice(null)} />
    </>
  );
  return { run, sheet: sheets };
}

type OverviewProps = {
  project: Project;
  /** Whether its tab is the one the page shows. */
  active: boolean;
  /** The tabs that can be opened from here. */
  tabs: readonly ProjectTab[];
  onSelectTab: (tab: ProjectTab) => void;
  /** Reads the project itself again. */
  onRefresh: () => unknown;
};

export function Overview({ project, active, tabs, onSelectTab, onRefresh }: OverviewProps) {
  const shown = useScreenShown();
  const inView = active && shown;
  const awake = useAppActive();
  const now = useNow(inView && awake);
  const area = useAreaWidth() - 2 * GAP;
  // On a computer a scroll bar can take some of it: the cards make room, but the shape is that of the whole area, or it could go back and forth.
  const [inside, setInside] = useState(area);
  const width = Math.min(area, inside);
  const layout = useLayout(project.id, inView && awake);
  const items = layout.state === 'ready' ? layout.answer.layout.items : NO_ITEMS;
  const textScale = useTextScale();
  const scale = useMemo(() => cardScaleFor(textScale), [textScale]);
  const frames = useMemo(() => framesOf(cellsOf(knownWidgets(items), shapeFor(area)), width, scale.fit), [items, area, width, scale]);
  const [onScreen, sight] = useOnScreen(frames, scale.fit);
  const names = useMemo(() => [...new Set([...onScreen].flatMap(sourcesOf))], [onScreen]);
  const sources = useSources(project.id, names, inView);

  const { run, sheet } = useActions(project, tabs, onSelectTab);
  const scroll = useTabScroll(project.id, 'overview');
  const refresh = () => Promise.all([onRefresh(), layout.readAgain(), refreshSources(project.id, { onScreen: names, all: items.flatMap(({ id }) => sourcesOf(id)) })]);
  const pull = usePullRefresh(refresh);

  return (
    <View style={styles.page}>
      <ScrollView
        {...scroll}
        refreshControl={pull}
        onLayout={(event) => { scroll.onLayout(event); sight.sized(event.nativeEvent.layout.height); }}
        onContentSizeChange={(content, height) => { scroll.onContentSizeChange(content, height); if (content) setInside(content - 2 * GAP); }}
        onScroll={(event) => sight.scrolled(event.nativeEvent.contentOffset.y)}
        scrollEventThrottle={100}
        contentContainerStyle={styles.content}
        // On a computer every scroll counts as a drag, the page's own to show what is being written too: the field would lose the focus.
        keyboardDismissMode={ON_COMPUTER ? 'none' : 'on-drag'}
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      >
        <Instead message={layout.state === 'error' ? layout.message : null} isEmpty={layout.state === 'ready' && !frames.length} onAgain={layout.readAgain} />
        {layout.state === 'reading' ? <Later><ActivityIndicator color={colors.accent} style={styles.reading} /></Later> : null}
        <View style={[styles.cards, { height: heightOfAll(frames) }]} onLayout={({ nativeEvent: { layout: { y, height } } }) => { if (height) sight.started(y); }}>
          <CardScaleContext.Provider value={scale}>
            {frames.map((frame) => (isWidgetId(frame.id) ? <Widget key={frame.id} id={frame.id} frame={frame} project={project} sources={sources} now={now} sight={sight} run={run} /> : null))}
          </CardScaleContext.Provider>
        </View>
      </ScrollView>
      <ScreenKeyboardSpacer />
      {sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: GAP },
  cards: { gap: GAP },
  reading: { marginTop: spacing.xl },
  instead: { alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.xl },
  insteadTitle: { color: colors.text, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  insteadText: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
});
