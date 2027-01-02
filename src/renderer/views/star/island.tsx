// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The island of the box at the foot of the projects list: the notice of the bypass (views/bypass-notice) while it is due,
// else the one that asks for a star. It is in index.html's #donate-bar (the donation box's place until 1.15, and its
// id since: the stylesheet, the Projects tab and the page's goldens know it by that). Mounted when the page has loaded,
// once the page knows which window it is.
import { mountIsland } from '../../app/mount';
import { BypassNotice, useBypassNotice } from '../bypass-notice/BypassNotice';
import { byIdInPage } from '../sidebar/owner-document';
import { StarBar } from './StarBox';

function FootBox({ bar }: Readonly<{ bar: HTMLElement }>): React.ReactElement {
  const { isDue, keep } = useBypassNotice();
  return isDue ? <BypassNotice bar={bar} keep={keep} /> : <StarBar bar={bar} />;
}

export function installStarIsland(): void {
  const mount = (): void => {
    const bar = byIdInPage('donate-bar');
    if (bar) mountIsland(bar, <FootBox bar={bar} />, { sync: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
}
