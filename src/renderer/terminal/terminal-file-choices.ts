// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a link that may be one of several files.
import { formatTarget } from '../../../shared/src/terminal-links';
import type { FileTarget, LinkEvent } from '../../../shared/src/terminal-links';
import { placeMenu, showContextMenu } from '../ui/context-menu';
import { present } from '../../common/present';

/** Makes each row of the menu a button the keyboard can press. */
function makeRowsButtons(menu: HTMLElement, choices: FileTarget[]): void {
  menu.querySelectorAll<HTMLElement>('.ctx-item').forEach((row, index) => {
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.title = formatTarget(present(choices[index], 'choice of the row'));
    row.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); row.click(); }
    };
  });
}

/** Asks which of the files a link names to open, at the click. */
export function chooseTerminalFile(event: LinkEvent | undefined, choices: FileTarget[], open: (choice: FileTarget) => unknown): void {
  const position = { x: event?.clientX || 20, y: event?.clientY || 20 };
  const menu = showContextMenu([
    { head: 'Open which file?' },
    // The choice itself gives its row the label; the menu reads none of its other fields.
    ...choices.map(choice => ({ ...choice, hint: formatTarget(choice), onClick: () => open(choice) })),
  ], position);
  menu.classList.add('terminal-file-choices');
  makeRowsButtons(menu, choices);
  placeMenu(menu, position);
  menu.querySelector<HTMLElement>('.ctx-item')?.focus();
}
