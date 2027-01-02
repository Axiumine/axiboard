// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A dialog in a div of its own at the end of the page's body.
import type { ReactElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { holdFocus } from '../../ui/modal-focus';
import { appendToPageBody, overlayTarget } from '../../ui/overlay-target';

interface Opening {
  holdsFocus?: boolean;
  /** What has the focus back when it closes: the button of a menu that is gone by then; else what had it. */
  opener?: Element | null;
}

const dialogsIn = (page: ParentNode): HTMLElement[] => [...page.querySelectorAll<HTMLElement>('[role="dialog"]')];

/**
 * Put `element` in a div of the page's body (as the legacy dialogs appended their overlay); the returned function takes
 * it away. With `holdsFocus` the focus goes into its dialog, stays there while Tab moves and returns when it closes.
 */
export function openInBody(render: (close: () => void) => ReactElement, { holdsFocus = false, opener }: Opening = {}): () => void {
  const container = document.createElement('div');
  // A container with no class: it stays in this page's body and brings nothing forward.
  appendToPageBody(container);
  const back = opener ?? container.ownerDocument.activeElement;
  let release = (): void => {};
  const close = (): void => {
    unmountIsland(container, { sync: true });
    container.remove();
    release();
    release = () => {};
  };
  // A dialog of its own may be in the container, or beside it: FormDialog goes to the body of the window the user is in.
  const page = overlayTarget('dialog').document;
  const older = new Set(dialogsIn(page));
  mountIsland(container, render(close), { sync: true });
  const dialog = holdsFocus ? [...dialogsIn(container), ...dialogsIn(page)].find((one) => !older.has(one)) : undefined;
  if (dialog) release = holdFocus(dialog, back);
  return close;
}
