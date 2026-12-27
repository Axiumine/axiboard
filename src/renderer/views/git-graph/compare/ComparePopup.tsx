// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comparison's popup over the window (D2b): the overlay and its panel as
// React elements, drawn at the end of the page's body (gitGraphDrawInBody: a
// root with no element of its own, through a portal), as appendChild put it.
// The panel is then the host of the comparison view (compare.ts draws that
// into it).
import { gitGraphDrawInBody, gitGraphUndrawInBody } from '../root';
import { present } from '../../../../common/present';

/** Draws the popup's overlay and panel at the end of the body; both elements. onBackdrop: a press on the overlay itself (beside the panel). */
export function gitGraphDrawComparePopup(onBackdrop?: () => void): { overlay: HTMLElement; panel: HTMLElement } {
  const overlay = gitGraphDrawInBody(
    <div
      id="gg-cmp-overlay"
      className="gg-cmp-overlay"
      data-react-owned=""
      onMouseDown={
        onBackdrop
          ? (e) => {
              if (e.target === e.currentTarget) onBackdrop();
            }
          : undefined
      }
    >
      <div className="gg-cmp-popup" role="dialog" aria-label="Compare commits" />
    </div>,
    document,
    { dialog: true },
  );
  return { overlay, panel: present(overlay.querySelector<HTMLElement>('.gg-cmp-popup'), 'panel of the comparison') };
}

/** Takes the popup's overlay out of the body (and lets its root go). */
export function gitGraphUndrawComparePopup(overlay: Element): void {
  gitGraphUndrawInBody(overlay);
}
