// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Corners.tsx — undo and redo at the bottom left, zoom and fit at the bottom right.
import { useSyncExternalStore, type MouseEvent, type ReactElement } from 'react';
import { useKit, useUi, type Kit } from '../board/kit';
import { Button } from './Button';
import { openMenu } from './open-menu';

export function HistoryButtons(): ReactElement {
  const { store } = useKit();
  const can = useSyncExternalStore(store.changed.on, () => `${store.history.has('undo')}:${store.history.has('redo')}`);
  const [canUndo, canRedo] = can.split(':').map((one) => one === 'true');
  return (
    <div className="wb-float wb-history">
      <Button icon="undo" label="Undo" keys="⌘Z" disabled={!canUndo} onClick={() => store.step('undo')} />
      <Button icon="redo" label="Redo" keys="⇧⌘Z" disabled={!canRedo} onClick={() => store.step('redo')} />
    </div>
  );
}

function zoomMenu(kit: Kit, button: Element): void {
  const now = Math.round(kit.engine.view.z * 100);
  openMenu(kit, button, 'Zoom', [
    ...[50, 100, 150, 200].map((percent) => ({ label: `${percent}%`, checked: now === percent, run: () => kit.engine.zoomTo(percent / 100) })),
    '-',
    { label: 'Fit all', icon: 'fit', keys: '⇧1', run: () => kit.engine.fit() },
    { label: 'Fit selection', icon: 'select', keys: '⇧2', disabled: kit.ui.getState().selection.size === 0, run: () => kit.engine.fit(kit.ui.getState().selection) },
  ]);
}

function Percent(): ReactElement {
  const kit = useKit();
  const percent = useSyncExternalStore(kit.engine.moved.on, () => Math.round(kit.engine.view.z * 100));
  return (
    <button type="button" className="wb-button wb-percent" title="Zoom" onClick={(event: MouseEvent) => zoomMenu(kit, event.currentTarget)}>
      {percent}%
    </button>
  );
}

export function ZoomBar(): ReactElement {
  const kit = useKit();
  const isMinimapShown = useUi((state) => state.isMinimapShown);
  return (
    <div className="wb-float wb-zoom">
      <Button icon="minus" label="Zoom out" keys="⌘−" onClick={() => kit.engine.zoomTo(kit.engine.view.z / 1.25)} />
      <Percent />
      <Button icon="plus" label="Zoom in" keys="⌘+" onClick={() => kit.engine.zoomTo(kit.engine.view.z * 1.25)} />
      <span className="wb-rule" />
      <Button icon="fit" label="Fit all" keys="⇧1" onClick={() => kit.engine.fit()} />
      <Button icon="map" label="Minimap" isOn={isMinimapShown} onClick={() => kit.ui.setState({ isMinimapShown: !isMinimapShown })} />
    </div>
  );
}
