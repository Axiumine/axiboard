// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is clicked in the voice's panel goes away with it: a line of a list, an
// example, Allow. The keyboard would be left nowhere, and Escape with it: it
// goes back to the field.

const isOut = (element: Element | null): boolean => !!element && (!element.isConnected || element.matches(':disabled'));

/** The `ref` of the panel: the focus that was in it stays in it. */
export function keepFocus(panel: HTMLDivElement): () => void {
  let had: Element | null = null;
  const follow = (): void => {
    had = document.activeElement;
  };
  const observer = new MutationObserver(() => {
    if (!isOut(had)) return;
    had = null;
    // Whoever went somewhere else on purpose stays there.
    const { activeElement } = document;
    if (activeElement === document.body || isOut(activeElement)) panel.querySelector<HTMLElement>('.voice-say input')?.focus();
  });
  panel.addEventListener('focusin', follow);
  observer.observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  return () => {
    panel.removeEventListener('focusin', follow);
    observer.disconnect();
  };
}
