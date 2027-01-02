// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// “Needs you”, first in the sidebar whatever it lists: what waits in all the projects. Nothing at all when nothing waits.
import { useLayoutEffect, useRef, type FocusEvent, type ReactElement } from 'react';
import { appValue } from '../../app/shell/state';
import { useValue } from '../../state/useStore';
import { useSettled } from '../confirmations/answer-guards';
import { sidebarDocument } from '../sidebar/page-lookups';
import { NeedCard } from './NeedCard';
import { useEveryNeed, type NeedsProjectRef } from './use-every-need';

interface TreeProject {
  id: string;
  name: string;
  status?: string;
}

function useProjects(): NeedsProjectRef[] {
  const tree = useValue(appValue('cachedProjectTreeAll')) as { projects?: TreeProject[] } | undefined;
  return (tree?.projects ?? []).map(({ id, name, status }) => ({ id, name, done: status === 'done' }));
}

/** The last thing that waits goes with the button the keyboard was on: the keyboard goes to the search field, which is next. */
function useKeptFocus(isShown: boolean): { onFocus: () => void; onBlur: (event: FocusEvent) => void } {
  // Whether it was in the section last: a button that is pressed is disabled, and the browser takes it away from there without a word.
  const had = useRef(false);
  useLayoutEffect(() => {
    if (isShown || !had.current) return;
    had.current = false;
    const page = sidebarDocument();
    // Whoever went somewhere else on purpose stays there.
    if (page.activeElement === page.body) page.getElementById('search-input')?.focus();
  }, [isShown]);
  return {
    onFocus: () => {
      had.current = true;
    },
    onBlur: ({ relatedTarget }) => {
      if (relatedTarget) had.current = false;
    },
  };
}

export function NeedsYou(): ReactElement | null {
  const needs = useEveryNeed(useProjects());
  const keys = (needs ?? []).map((need) => `${need.projectId}:${need.from}:${need.row.key}`);
  const settled = useSettled(keys.join());
  const keptFocus = useKeptFocus(keys.length > 0);
  if (!needs?.length) return null;
  return (
    <section className="needs" aria-label="Needs you" {...keptFocus}>
      <h2 className="needs-head">
        Needs you <span className="needs-count">{needs.length}</span>
      </h2>
      <ul className="needs-list">
        {needs.map((need, i) => (
          <NeedCard key={keys[i]} need={need} settled={settled} />
        ))}
      </ul>
    </section>
  );
}
