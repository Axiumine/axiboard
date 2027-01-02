// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// “Needs you”, first in the sidebar whatever it lists: what waits in all the projects. Nothing at all when nothing waits.
import { useLayoutEffect, useRef, type FocusEvent, type ReactElement } from 'react';
import { appValue } from '../../app/shell/state';
import { useValue } from '../../state/useStore';
import { useSettled } from '../confirmations/answer-guards';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { sidebarDocument } from '../sidebar/page-lookups';
import { NeedCard } from './NeedCard';
import { needsFolded, setNeedsFolded } from './needs-fold';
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

interface HeadProps {
  count: number;
  isFolded: boolean;
  /** What the first of them says: beside the title while the list is folded. */
  first: string;
}

/** The title folds the list and opens it; nothing of what waits can be taken out of it. */
function NeedsHead({ count, isFolded, first }: Readonly<HeadProps>): ReactElement {
  return (
    <h2 className="needs-head">
      <button type="button" className="needs-toggle" aria-expanded={!isFolded} title={isFolded ? 'Show what needs you' : 'Fold what needs you'} onClick={() => setNeedsFolded(!isFolded)}>
        <Icon svg={PICONS.chevronRight(11)} />
        Needs you <span className="needs-count">{count}</span>
        {isFolded ? <span className="needs-first">{first}</span> : null}
      </button>
    </h2>
  );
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
  const isFolded = useValue(needsFolded);
  const needs = useEveryNeed(useProjects()) ?? [];
  const keys = needs.map((need) => `${need.projectId}:${need.from}:${need.row.key}`);
  const settled = useSettled(keys.join());
  const keptFocus = useKeptFocus(keys.length > 0);
  const [first] = needs;
  if (!first) return null;
  return (
    <section className="needs" aria-label="Needs you" {...keptFocus}>
      <NeedsHead count={needs.length} isFolded={isFolded} first={first.row.text} />
      {isFolded ? null : (
        <ul className="needs-list">
          {needs.map((need, i) => (
            <NeedCard key={keys[i]} need={need} settled={settled} />
          ))}
        </ul>
      )}
    </section>
  );
}
