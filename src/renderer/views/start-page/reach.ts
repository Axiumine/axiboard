// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The placeholder stays displayed under some of the pages that cover it: then Tab and assistive technology must not
// reach the start page's buttons. The pages are followed by their own display, whichever code shows or hides them.

/** The pages of the main area laid over the placeholder. The project's page is one only away from the Session tab. */
const PAGES = ['stats-viewer', 'memory-viewer', 'agent-viewer', 'plan-viewer', 'project-viewer', 'settings-viewer', 'process-viewer', 'jsonl-viewer'];

/** Makes the placeholder inert while a page covers it. Called once, with the main page's containers in place. */
export function followPlaceholderCover(): void {
  const main = document.getElementById('main');
  const placeholder = document.getElementById('placeholder');
  if (!main || !placeholder) return;
  const pages = PAGES.map((id) => document.getElementById(id)).filter((page) => page !== null);
  const covers = (page: HTMLElement): boolean => page.style.display !== 'none' && !(page.id === 'project-viewer' && main.classList.contains('project-working'));
  const update = (): void => {
    placeholder.inert = pages.some(covers);
  };
  const observer = new MutationObserver(update);
  observer.observe(main, { attributeFilter: ['class'] });
  for (const page of pages) observer.observe(page, { attributeFilter: ['style'] });
  update();
}
