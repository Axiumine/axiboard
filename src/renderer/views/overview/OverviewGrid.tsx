// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Overview: its widgets, where its layout puts them, or in two columns or one where there is no room for the
// grid; and, while the user composes it, the editor in its place (edit/EditView.tsx). It is a React root of its own, which
// stays while the project's page is drawn again around it: it reads its layout (use-layout.ts) and the sources of the
// widgets on screen (use-sources.ts) by itself, those for both.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ReactElement, RefObject } from 'react';
import type { Items } from '../../../../shared/src/overview/edit';
import { isWidgetId, knownWidgets } from '../../../../shared/src/overview/layout';
import type { OverviewShape } from '../../../../shared/src/overview/phone-layout';
import { sourcesOf } from '../../../../shared/src/overview/registry';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { useNow } from '../factory/use-now';
import type { PProject } from '../projects/types';
import { cellsOf } from './cells';
import type { Shown } from './edit/EditGrid';
import { EditView } from './edit/EditView';
import { openEdit, useOpenEdit, whenEditAsked, type OpenEdit } from './edit/open-edits';
import { useOnScreen, useShape } from './use-area';
import { useLayout } from './use-layout';
import { useSources } from './use-sources';
import { Widget } from './Widget';

const MINUTE = 60_000;
const NO_ITEMS: Items = [];
const neverChanges = (): (() => void) => () => {};

/** The widgets on screen: those being composed, or `saved`. */
function useItems(open: OpenEdit | null, saved: Items): Items {
  return useSyncExternalStore(open?.store.subscribe ?? neverChanges, () => open?.store.state().edit.items ?? saved);
}

const byId = (a: string, b: string): number => (a < b ? -1 : 1);

/** The same list until a widget comes or goes, wherever they are moved. */
function useIds(items: Items): readonly string[] {
  const key = items.map(({ id }) => id).filter(isWidgetId).sort(byId).join(' ');
  return useMemo(() => key.split(' ').filter(Boolean), [key]);
}

type GridProps = Shown & Readonly<{
  layout: ReturnType<typeof useLayout>;
  items: Items;
  shape: OverviewShape;
  editButton: RefObject<HTMLButtonElement | null>;
  onEdit: () => void;
}>;

function Grid({ layout, items, shape, editButton, onEdit, ...shown }: GridProps): ReactElement {
  const cells = useMemo(() => cellsOf(knownWidgets(items), shape), [items, shape]);
  const isReady = layout.state === 'ready';
  return (
    <>
      {layout.state === 'error' ? (
        <div className="git-empty-state" role="alert">
          <div className="git-empty-title">Could not read the layout of the Overview</div>
          <div>{layout.message}</div>
          <button type="button" className="ws-btn ws-btn--sm" onClick={layout.readAgain}>Try again</button>
        </div>
      ) : null}
      {isReady ? (
        <div className="ov-e-open">
          <button type="button" className="ws-btn ws-btn--sm" ref={editButton} title="Add, move and resize the widgets" onClick={onEdit}><Icon svg={PICONS.pencil(12)} />Edit overview</button>
        </div>
      ) : null}
      {isReady && !cells.length ? (
        <div className="git-empty-state">
          <div className="git-empty-title">This Overview has no widgets</div>
          <div>Press Edit overview to choose what it shows.</div>
        </div>
      ) : null}
      <div className={`ov-w-grid is-${shape}`}>
        {cells.map(cell => (isWidgetId(cell.id) ? <Widget key={cell.id} id={cell.id} cell={cell} {...shown} /> : null))}
      </div>
    </>
  );
}

/**
 * When the edit ends, the Overview is where its grid was left, and the focus is on the button that starts it. `keep` is for
 * when it starts, as its grid is where the Overview was.
 */
function useBackFromEdit(area: RefObject<HTMLElement | null>, editButton: RefObject<HTMLElement | null>, isEditing: boolean): { scrolled: RefObject<number>; keep: () => void } {
  const scrolled = useRef(0);
  const wasEditing = useRef(isEditing);
  useLayoutEffect(() => {
    const isBack = wasEditing.current && !isEditing;
    wasEditing.current = isEditing;
    if (!isBack) return;
    const view = area.current?.parentElement;
    if (view) view.scrollTop = scrolled.current;
    if (document.activeElement === document.body) editButton.current?.focus({ preventScroll: true });
  }, [area, editButton, isEditing]);
  const keep = useCallback(() => { scrolled.current = area.current?.parentElement?.scrollTop ?? 0; }, [area]);
  return { scrolled, keep };
}

export function OverviewGrid({ project }: Readonly<{ project: PProject }>): ReactElement {
  const area = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const layout = useLayout(project.id);
  const open = useOpenEdit(project.id);
  const shape = useShape(area);
  const answer = layout.state === 'ready' ? layout.answer : null;
  const items = useItems(open, answer?.layout.items ?? NO_ITEMS);
  const onScreen = useOnScreen(area, useIds(items), open ? 'edit' : 'grid');
  const names = useMemo(() => [...new Set([...onScreen].flatMap(sourcesOf))], [onScreen]);
  const shown: Shown = { project, sources: useSources(project.id, names), now: useNow(MINUTE / 2) };
  const { scrolled, keep } = useBackFromEdit(area, editButton, open !== null);
  const onEdit = useCallback(() => {
    if (!answer) return;
    keep();
    openEdit(project, answer);
  }, [project, answer, keep]);
  // Asked for by its command before the layout was read, it starts when that is there.
  useEffect(() => (answer ? whenEditAsked(project.id, onEdit) : undefined), [project.id, answer, onEdit]);
  return (
    <div ref={area} className={open ? 'ov-e-area' : undefined}>
      {open
        ? <EditView key={open.project.id} open={open} scrolled={scrolled} {...shown} />
        : <Grid layout={layout} items={items} shape={shape} editButton={editButton} onEdit={onEdit} {...shown} />}
    </div>
  );
}
