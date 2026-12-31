// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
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
import { askEdit, useAskedEdit, useEditPage, useOpenEdit } from '@/overview/edit/open-edits';
import { useFieldInSight } from '@/overview/field-in-sight';
import { CardScaleContext, cardScaleFor, GAP } from '@/overview/fit';
import { useFittedFrames } from '@/overview/fitted';
import { framesOf, heightOfAll } from '@/overview/frames';
import { useLayout, type LayoutRead } from '@/overview/layout-queries';
import { useNow } from '@/overview/now';
import { useOnScreen } from '@/overview/on-screen';
import { refreshSources, useSources } from '@/overview/queries';
import type { Project } from '@/projects/model';
import { ProjectSessionContext, useOpenSession } from '@/projects/open-session';
import type { ProjectTab } from '@/projects/tabs';
import { ON_COMPUTER } from '@/shell/words';
import { useCapability } from '@/store/connection';
import { useAppActive } from '@/terminal/app-active';
import { colors, spacing } from '@/theme';
import { cellsOf } from '@axiboard/shared/overview/cells';
import { isWidgetId, knownWidgets } from '@axiboard/shared/overview/layout';
import { shapeFor } from '@axiboard/shared/overview/phone-layout';
import { sourcesOf } from '@axiboard/shared/overview/registry';
import type { Placed } from '@axiboard/shared/overview/types';
import { ActionButton } from './bodies/parts';
import { EditButton } from './edit/EditButton';
import { EditView } from './edit/EditView';
import { Later } from './Later';
import { usePhoneNeeds } from './PhoneNeeds';
import { Widget, type RunOf } from './Widget';

// A project's Overview: its widgets, where its layout puts them, or in two columns or one where there is no room for the
// grid. It reads its layout (overview/layout-queries.ts) and the sources of the widgets on screen (overview/queries.ts) by
// itself, while its tab is the one in view. While it is composed (edit/EditView.tsx) that takes its place.

const NO_ITEMS: readonly Placed[] = [];

type InsteadProps = {
  layout: LayoutRead;
  isEmpty: boolean;
  /** How to put some in it: nowhere on a computer that cannot save them. */
  howToFill: string | null;
  onAgain: () => Promise<unknown>;
};

/** What there is in place of the widgets: that there are none, or why they could not be read. */
function Instead({ layout, isEmpty, howToFill, onAgain }: InsteadProps) {
  if (isEmpty) {
    return (
      <View style={styles.instead}>
        <Text style={styles.insteadTitle}>This Overview has no widgets</Text>
        {howToFill === null ? null : <Text style={styles.insteadText}>{howToFill}</Text>}
      </View>
    );
  }
  if (layout.state === 'reading')
    return (
      <Later>
        <ActivityIndicator color={colors.accent} style={styles.reading} />
      </Later>
    );
  if (layout.state !== 'error') return null;
  return (
    <View style={styles.instead} aria-live="polite">
      <Text style={styles.insteadTitle}>Could not read the layout of the Overview</Text>
      <Text style={styles.insteadText}>{layout.message}</Text>
      <ActionButton boxed text="Try again" action={{ op: 'read-again', sources: [] }} onAction={() => onAgain().then(() => true)} />
    </View>
  );
}

/** Whether the Overview is on screen, for what asks later than it was drawn. */
function useIsInView(inView: boolean): () => boolean {
  const now = useRef(inView);
  useEffect(() => {
    now.current = inView;
    return () => {
      now.current = false;
    };
  }, [inView]);
  return useCallback(() => now.current, []);
}

/** Runs the actions of the widgets on this page, with the sheet that some of them open. */
function useActions({ project, tabs, onSelectTab: selectTab, inView }: Pick<InViewProps, 'project' | 'tabs' | 'onSelectTab' | 'inView'>): { run: RunOf; sheet: ReactElement } {
  const [start, setStart] = useState<StartRequest | null>(null);
  const [choice, setChoice] = useState<{ title: string; options: SheetOption[] } | null>(null);
  const factory = useFactoryMarks(project.id);
  const openSession = useOpenSession();
  const hasSessions = useContext(ProjectSessionContext) !== null;
  const isInView = useIsInView(inView);
  const page: OverviewPage = {
    project,
    tabs,
    openSession,
    selectTab,
    hasSessions,
    isInView,
    choose: (title, options) => setChoice({ title, options }),
    start: (request, id) => setStart({ ...request, factoryKey: buildKeyOf(factory, itemKeyOf(request.planItem.file === 'plan' ? 'plan' : 'todo', id)) }),
  };
  // What is pressed finds the page as it is then: the widgets are not drawn again for it.
  const latest = useRef(page);
  useEffect(() => {
    latest.current = page;
  });
  const run = useCallback<RunOf>((id, action, from) => runAction(latest.current, action, { ...from, sources: sourcesOf(id) }), []);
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

/** Where one of the two is on screen, and what both show. */
type InViewProps = Omit<OverviewProps, 'active'> & { inView: boolean; layout: ReturnType<typeof useLayout>; now: number; /** Of what is inside the edges, in dp. */ area: number };

const HOW_TO_FILL = { button: 'Press Edit overview to choose what it shows.', menu: 'Edit overview, in the menu of the project, chooses what it shows.' };

function Widgets({ project, inView, layout, now, area, tabs, onSelectTab, onRefresh }: InViewProps) {
  // On a computer a scroll bar can take some of it: the cards make room, but the shape is that of the whole area, or it could go back and forth.
  const [inside, setInside] = useState(area);
  const width = Math.min(area, inside);
  const shape = shapeFor(area);
  const items = layout.state === 'ready' ? layout.answer.layout.items : NO_ITEMS;
  const scale = useContext(CardScaleContext);
  const cells = useMemo(() => cellsOf(knownWidgets(items), shape), [items, shape]);
  const needs = usePhoneNeeds(project.id, cells, { phone: !ON_COMPUTER && shape === 'one', inView });
  const laid = useMemo(() => framesOf(needs.cells, width, scale.fit), [needs.cells, width, scale]);
  const [frames, tell] = useFittedFrames(laid, ON_COMPUTER && shape === 'grid');
  const [onScreen, seen] = useOnScreen(frames, scale.fit);
  const sight = useMemo(
    () => ({
      ...seen,
      measured: (id: string, height: number) => {
        seen.measured(id, height);
        tell(id, height);
      },
    }),
    [seen, tell],
  );
  const names = useMemo(() => [...new Set([...onScreen].flatMap(sourcesOf))], [onScreen]);
  const sources = useSources(project.id, names, inView);
  const canEdit = useCapability('save-overview-layout');

  const { run, sheet } = useActions({ project, tabs, onSelectTab, inView });
  const scroll = useTabScroll(project.id, 'overview');
  const keepFieldInSight = useFieldInSight(scroll.ref);
  const refresh = () => Promise.all([onRefresh(), layout.readAgain(), refreshSources(project.id, { onScreen: names, all: items.flatMap(({ id }) => sourcesOf(id)) })]);
  const pull = usePullRefresh(refresh);

  return (
    <View style={styles.page}>
      <ScrollView
        {...scroll}
        refreshControl={pull}
        onLayout={(event) => {
          scroll.onLayout(event);
          sight.sized(event.nativeEvent.layout.height);
          keepFieldInSight(event.nativeEvent.layout.height);
        }}
        onContentSizeChange={(content, height) => {
          scroll.onContentSizeChange(content, height);
          if (content) setInside(content - 2 * GAP);
        }}
        onScroll={(event) => sight.scrolled(event.nativeEvent.contentOffset.y)}
        scrollEventThrottle={100}
        contentContainerStyle={styles.content}
        // On a computer every scroll counts as a drag, the page's own to show what is being written too: the field would lose the focus.
        keyboardDismissMode={ON_COMPUTER ? 'none' : 'on-drag'}
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      >
        {canEdit && shape === 'grid' && layout.state === 'ready' ? <EditButton onPress={() => askEdit(project.id)} /> : null}
        {needs.top}
        <Instead layout={layout} isEmpty={layout.state === 'ready' && !frames.length} howToFill={canEdit ? HOW_TO_FILL[shape === 'grid' ? 'button' : 'menu'] : null} onAgain={layout.readAgain} />
        <View
          style={[styles.cards, { height: heightOfAll(frames) }]}
          onLayout={({
            nativeEvent: {
              layout: { y, height },
            },
          }) => {
            if (height) sight.started(y);
          }}
        >
          {frames.map((frame) => (isWidgetId(frame.id) ? <Widget key={frame.id} id={frame.id} frame={frame} project={project} sources={sources} now={now} sight={sight} isOnScreen={onScreen.has(frame.id)} run={run} /> : null))}
        </View>
      </ScrollView>
      <ScreenKeyboardSpacer />
      {sheet}
    </View>
  );
}

export function Overview({ active, ...props }: OverviewProps) {
  const { project } = props;
  const shown = useScreenShown();
  const inView = active && shown;
  const awake = useAppActive();
  const now = useNow(inView && awake);
  const area = useAreaWidth() - 2 * GAP;
  const layout = useLayout(project.id, inView && awake);
  const textScale = useTextScale();
  const scale = useMemo(() => cardScaleFor(textScale), [textScale]);
  const open = useOpenEdit(project.id);
  useEditPage(project.id);
  // An edit starts from what the computer has now, not from an older one that is being read again.
  useAskedEdit(project, inView && layout.state === 'ready' && !layout.isReading ? layout.answer : null);
  return <CardScaleContext.Provider value={scale}>{open ? <EditView key={open.project.id} open={open} project={project} inView={inView} now={now} area={area} /> : <Widgets {...props} inView={inView} layout={layout} now={now} area={area} />}</CardScaleContext.Provider>;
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
