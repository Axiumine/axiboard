// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { colors } from '@/theme';

// What a page does under a mouse and a phone's screen has no use for: what can
// be pressed lights up, a button that is only an icon says its name, and a
// field shows the focus with a thin line of the theme's, not the browser's.

const PRESSABLE = '[tabindex="0"][role="button"], [tabindex="0"][role="tab"], [tabindex="0"][role="checkbox"], [tabindex="0"][role="link"], button[tabindex="0"]';

const style = document.createElement('style');
style.textContent = `
@media (hover: hover) {
  :is(${PRESSABLE}):hover { background-image: linear-gradient(rgba(128,128,150,0.10), rgba(128,128,150,0.10)); }
}
:focus:not(:focus-visible) { outline: none; }
:is(${PRESSABLE}):focus-visible { outline: 2px solid ${colors.accent}; outline-offset: -2px; }
input:focus, textarea:focus { outline: 1px solid ${colors.accent}; outline-offset: -1px; }
[role="search"] input:focus { outline: none; }
::selection { background: rgba(128,136,255,0.35); }
`;
document.head.append(style);

// The name of what has none written on it, taken from what a screen reader is told.
document.addEventListener('mouseover', (event) => {
  const named = event.target instanceof Element ? event.target.closest<HTMLElement>('[aria-label]') : null;
  if (!named || named.matches('input, textarea, iframe')) return;
  const label = named.getAttribute('aria-label') ?? '';
  // An icon of the icon font is a character of its own, beyond the letters; what a
  // screen reader is not told (the number in a tab's icon) is not its name either.
  let text = named.textContent ?? '';
  for (const hidden of named.querySelectorAll('[aria-hidden="true"]')) text = text.replace(hidden.textContent ?? '', '');
  const written = text.replace(/[\u{e000}-\u{f8ff}\u{f0000}-\u{10ffff}]/gu, '').trim();
  const title = written ? '' : label;
  if (named.title !== title) named.title = title;
});

export {};
