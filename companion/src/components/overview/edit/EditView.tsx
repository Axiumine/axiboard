// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import { EDITOR, isUnderDialog, useEditKeys } from '@/overview/edit/computer';
import { askWhichStays, cancelEdit, setInSight } from '@/overview/edit/leave';
import { closeEdit, enter, isEntered, type OpenEdit } from '@/overview/edit/open-edits';
import type { Aim } from '@/overview/edit/sight';
import type { Project } from '@/projects/model';
import { ON_COMPUTER } from '@/shell/words';
import type { Direction, EditScope } from '@axiboard/shared/overview/edit';
import type { EditState, EditStore } from '@axiboard/shared/overview/edit-store';
import { shapeFor } from '@axiboard/shared/overview/phone-layout';
import { AddSheet } from './AddSheet';
import { Announcer } from './Announcer';
import { EditBar } from './EditBar';
import { EditGrid } from './EditGrid';
import { EditList } from './EditList';
import { ScopePage, ScopeSheet } from './ScopeSheet';
import { SizeSheet } from './SizeSheet';

// An Overview while it is composed, in place of its widgets: in the grid where there is room for it, else in a list. What is
// composed is not here but in overview/edit/open-edits.ts: it goes on when the screen is turned, folded or built again.

const WIDER: Readonly<Record<Direction, { w: number; h: number }>> = { left: { w: -1, h: 0 }, right: { w: 1, h: 0 }, up: { w: 0, h: -1 }, down: { w: 0, h: 1 } };

/** An arrow on a widget: in the grid as on the desktop, in the list up or down in it. */
function onArrow(store: EditStore, isGrid: boolean, id: string, { to, isShift }: { to: Direction; isShift: boolean }): void {
  const { items } = store.state().edit;
  const item = items.find((one) => one.id === id);
  if (!item) return;
  const { w, h } = WIDER[to];
  if (isGrid && isShift) store.resize(id, item.w + w, item.h + h);
  else if (isGrid) store.nudge(id, to);
  else if (h !== 0) store.order(id, items.indexOf(item) + h);
}

/** While the edit is on screen: what leaves it asks first, Back is Cancel, and another layout that was found is asked about. */
function useOnPage(open: OpenEdit, inView: boolean, found: EditState['found']): void {
  useEffect(() => (inView ? setInSight(open) : undefined), [open, inView]);
  useEffect(() => {
    if (inView && found) askWhichStays(open);
  }, [open, inView, found]);
  useEffect(() => {
    if (!inView) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      // Escape closes the dialog alone.
      if (!isUnderDialog()) cancelEdit(open);
      return true;
    });
    return () => subscription.remove();
  }, [open, inView]);
}

/** The question which projects it is for: at the start, where Cancel gives up the edit, and then from the bar. */
function useScopeQuestion(open: OpenEdit) {
  const [isFirst, setIsFirst] = useState(() => !isEntered(open));
  const [isAsked, setIsAsked] = useState(isFirst);
  // Each time a new sheet: one that the phone refused to show would never come.
  const [round, setRound] = useState(0);
  const end = () => {
    setIsFirst(false);
    setIsAsked(false);
  };
  return {
    isFirst,
    isAsked,
    round,
    ask: () => {
      setIsAsked(true);
      setRound((before) => before + 1);
    },
    onChosen: (scope: EditScope) => {
      enter(open);
      open.store.setScope(scope);
      end();
    },
    onClose: () => {
      if (isEntered(open)) end();
      else closeEdit(open);
    },
  };
}

type EditViewProps = {
  open: OpenEdit;
  project: Project;
  inView: boolean;
  now: number;
  /** The width inside the edges, in dp. */
  area: number;
};

export function EditView({ open, project, inView, now, area }: EditViewProps) {
  const { store } = open;
  const state = useSyncExternalStore(store.subscribe, store.state);
  const { edit, last, found } = state;
  const { items } = edit;
  const isGrid = shapeFor(area) === 'grid';
  const question = useScopeQuestion(open);
  const [isAdding, setIsAdding] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ aim: Aim; last: EditState['last'] } | null>(null);
  const pick = useCallback((id: string) => setPicked(id), []);

  useOnPage(open, inView, found);
  useEditKeys(inView, {
    items,
    onArrow: (id, to, isShift) => onArrow(store, isGrid, id, { to, isShift }),
    onRemove: (id) => store.remove(id),
    onPick: pick,
    onUndo: () => store.undo(),
    onRedo: () => store.redo(),
  });

  if (question.isFirst && !ON_COMPUTER) return <ScopePage open={open} edit={edit} onChosen={question.onChosen} onClose={question.onClose} />;
  const show = (id: string) => {
    setIsAdding(false);
    setAsked({ aim: { id }, last });
  };
  const body = { store, items, added: last.isNew ? last.id : null, aim: asked?.last === last ? asked.aim : last, onPick: pick };
  return (
    <View style={styles.page} nativeID={EDITOR}>
      <EditBar open={open} state={state} isWide={isGrid} onScope={question.ask} onAdd={() => setIsAdding(true)} />
      {isGrid ? <EditGrid {...body} project={project} inView={inView} now={now} area={area} /> : <EditList {...body} />}
      <SizeSheet store={store} items={items} id={picked} isGrid={isGrid} onClose={() => setPicked(null)} />
      <AddSheet visible={isAdding} items={items} onAdd={(id) => store.add(id)} onShow={show} onClose={() => setIsAdding(false)} />
      <ScopeSheet key={question.round} visible={question.isAsked && inView} open={open} edit={edit} onChosen={question.onChosen} onClose={question.onClose} />
      <Announcer last={last} />
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1 } });
