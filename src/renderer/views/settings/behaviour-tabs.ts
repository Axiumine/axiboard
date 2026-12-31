// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tabs of the Settings page: a click or an arrow key shows a tab's pane,
// and the tab of a section with nothing in it is hidden.
import { present } from '../../../common/present';

export function bindTabs(body: HTMLElement): void {
  const tabs = [...body.querySelectorAll<HTMLElement>('.settings-tab')];
  const select = (tab: HTMLElement) => {
    for (const t of tabs) {
      const on = t === tab;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      present(body.querySelector<HTMLElement>(`.settings-pane[data-tab="${t.dataset.tab}"]`), 'pane of the tab').hidden = !on;
    }
    const title = body.querySelector('.settings-page-title');
    if (title) title.textContent = tab.textContent;
    body.scrollTop = 0;
  };
  for (const tab of tabs) {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (e) => {
      const shown = tabs.filter((t) => !t.hidden);
      const i = shown.indexOf(tab);
      const after = shown[(i + 1) % shown.length];
      const before = shown[(i - 1 + shown.length) % shown.length];
      const next = ({ ArrowDown: after, ArrowRight: after, ArrowUp: before, ArrowLeft: before, Home: shown[0], End: shown[shown.length - 1] } as Record<string, HTMLElement | undefined>)[e.key];
      if (!next) return;
      e.preventDefault();
      select(next);
      next.focus();
    });
  }
}

export function hideTabIfEmpty(body: HTMLElement, key: string, section: HTMLElement): void {
  const tab = body.querySelector<HTMLElement>(`.settings-tab[data-tab="${key}"]`);
  if (tab) tab.hidden = section.hidden || !section.innerHTML.trim();
}
