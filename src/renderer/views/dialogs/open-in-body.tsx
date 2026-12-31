// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A dialog in a div of its own at the end of the page's body.
import type { ReactElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { holdFocus } from '../../ui/modal-focus';
import { appendToPageBody } from '../../ui/overlay-target';

/**
 * Put `element` in a div of the page's body (as the legacy dialogs appended their overlay); the returned function takes
 * it away. With `holdsFocus` the focus goes into its dialog, stays there while Tab moves and returns when it closes.
 */
export function openInBody(render: (close: () => void) => ReactElement, { holdsFocus = false } = {}): () => void {
  const container = document.createElement('div');
  // A container with no class: it stays in this page's body and brings nothing forward.
  appendToPageBody(container);
  const opener = container.ownerDocument.activeElement;
  let release = (): void => {};
  const close = (): void => {
    unmountIsland(container, { sync: true });
    container.remove();
    release();
    release = () => {};
  };
  mountIsland(container, render(close), { sync: true });
  const dialog = holdsFocus ? container.querySelector<HTMLElement>('[role="dialog"]') : null;
  if (dialog) release = holdFocus(dialog, opener);
  return close;
}
