// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Cmd/Ctrl+F in the diffs, those shown as text (<pre class="git-diff">) and those
// drawn by lines (.git-hunks): the Git tab's pane and a pull request's tabs. The bar
// and the search are the message viewer's (views/transcript/message-search.tsx), one
// line of a diff at a time.
import { registerKeys } from '../../app/keymap/keymap';
import { elementOf } from '../../ui/event-target';
import { createMessageSearch } from '../transcript/message-search';
import type { MessageSearch } from '../transcript/message-search';

/** Where diffs are shown: each gets a bar of its own the first time it is searched. */
const AREAS = '.git-diff-pane, .pr-tab-body';

const DIFFS = 'pre.git-diff, .git-hunks';

const searches = new WeakMap<Element, { host: HTMLElement; search: MessageSearch }>();
let installed = false;

const isMac = (): boolean => /Mac|iPhone|iPad/.test(navigator.platform);

/** Cmd+F on a Mac, Ctrl+F elsewhere, with nothing else held. */
function isFindPress(event: KeyboardEvent): boolean {
  const mod = isMac() ? event.metaKey : event.ctrlKey;
  return mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f';
}

const searchable = (area: Element): boolean => area.getClientRects().length > 0 && !!area.querySelector(DIFFS);

/** The area of a press: the one it was made in, or the diff beside the list of files of the Changes view it was made in. */
const areaAt = (target: Element): HTMLElement | null | undefined => target.closest<HTMLElement>(AREAS) ?? target.closest('.git-changes')?.querySelector<HTMLElement>('.git-diff-pane');

/** The area the press is for: that of where it was made, or the one on screen when it was nowhere in particular. */
function areaOf(event: KeyboardEvent): HTMLElement | undefined {
  const target = elementOf(event.target);
  const nowhere = !target || target === document.body || target === document.documentElement;
  const areas = nowhere ? [...document.querySelectorAll<HTMLElement>(AREAS)] : [areaAt(target)];
  return areas.find((area): area is HTMLElement => !!area && searchable(area));
}

/** The lines of the diffs that are open (a diff with no lines of its own is searched whole). */
function lines(area: HTMLElement): Element[] {
  return [...area.querySelectorAll(DIFFS)]
    .filter((diff) => !diff.closest('[hidden]'))
    .flatMap((diff) => {
      const found = [...diff.querySelectorAll('.git-diff-line, .git-dl-text')];
      return found.length ? found : [diff];
    });
}

function searchOf(area: HTMLElement): MessageSearch {
  let known = searches.get(area);
  if (!known) {
    const host = document.createElement('div');
    host.className = 'diff-find';
    const search = createMessageSearch(host, area, {
      entries: () => lines(area),
      reveal: (range) => {
        range.startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' });
      },
      label: 'Find in the diff',
      className: 'diff-find-bar',
    });
    // Another file, or more of them: what is marked is searched again. The bar's own changes are not the diff's.
    new MutationObserver((changes) => {
      if (changes.some((change) => !host.contains(change.target) && !(change.target === area && [...change.addedNodes].includes(host)))) search.refresh();
    }).observe(area, { childList: true, subtree: true });
    known = { host, search };
    searches.set(area, known);
  }
  if (known.host.parentElement !== area) area.prepend(known.host);
  return known.search;
}

/** Once a page: the key is its own. */
function installDiffFind(): void {
  if (installed) return;
  installed = true;
  registerKeys({
    id: 'diff-find',
    target: 'document',
    phase: 'capture',
    windows: 'this',
    handler: (event) => {
      if (!isFindPress(event)) return false;
      const area = areaOf(event);
      if (!area) return false;
      event.preventDefault();
      searchOf(area).open();
      return true;
    },
  });
}

export { installDiffFind };
