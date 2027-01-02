// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// QuickBar.tsx — the bar over the selection. It follows the view with no drawing of React: only its place is written.
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactElement, type RefObject } from 'react';
import { around, listed } from '../../../../../shared/src/workboard/geometry';
import { useKit, useUi, type Kit } from '../board/kit';
import { Button } from './Button';
import { quickItems } from './quick-items';

const GAP = 30;
const TOP = 56;

function place(kit: Kit, bar: HTMLElement): void {
  const boxes = [...kit.ui.getState().selection].flatMap((id) => listed(kit.store.doc.boxOf(id)));
  const box = around(boxes);
  if (!box) return;
  const [x, y, w, h] = kit.engine.onScreen(box);
  const { width, height } = kit.engine.size;
  const over = y - bar.offsetHeight - GAP;
  const under = y + h + GAP - 2;
  // Over the selection; under it when there is no room; else at the top.
  const below = under < height - 110 ? under : TOP;
  const top = over > TOP ? over : below;
  bar.style.left = `${Math.max(8, Math.min(width - bar.offsetWidth - 8, x + w / 2 - bar.offsetWidth / 2))}px`;
  bar.style.top = `${top}px`;
}

function usePlace(kit: Kit, bar: RefObject<HTMLDivElement | null>): void {
  const again = (): void => {
    if (bar.current) place(kit, bar.current);
  };
  useLayoutEffect(again);
  useEffect(() => kit.engine.moved.on(again));
}

function Bar(): ReactElement {
  const kit = useKit();
  const bar = useRef<HTMLDivElement>(null);
  // Drawn again when the board changes.
  useSyncExternalStore(kit.engine.subscribe, kit.engine.mounted);
  usePlace(kit, bar);
  return (
    <div ref={bar} className="wb-float wb-quick wb-keeps-writing" role="toolbar" aria-label="Selection">
      {quickItems(kit).map(({ swatch, ...item }) =>
        swatch === undefined ? (
          <Button key={item.label} {...item} size={15} />
        ) : (
          <button key={item.label} type="button" className="wb-button" title={item.label} aria-label={item.label} onClick={item.onClick}>
            <i className="wb-swatch" style={{ background: swatch }} />
          </button>
        ),
      )}
    </div>
  );
}

export function QuickBar(): ReactElement | null {
  const isShown = useUi((state) => state.selection.size > 0 && state.editing === null && !state.isBusy);
  return isShown ? <Bar /> : null;
}
