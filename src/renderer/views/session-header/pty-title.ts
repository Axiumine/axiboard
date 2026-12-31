// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal's own title in the session's header: not said when it repeats the session's title or the CLI's name.

const CLI_NAMES = ['claude code', 'claude', 'codex', 'opencode'];

/** Without the mark a CLI puts before its title, and without where it was cut. */
const words = (text: string): string =>
  text
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/(\.{3}|…)$/, '')
    .trim();

function saysAgain(title: string, name: string): boolean {
  const said = words(title);
  const known = words(name);
  return CLI_NAMES.includes(said) || (!!said && !!known && (known.startsWith(said) || said.startsWith(known)));
}

export function showPtyTitle(element: HTMLElement, title: string, name: string): void {
  element.textContent = title;
  element.style.display = title && !saysAgain(title, name) ? '' : 'none';
}
