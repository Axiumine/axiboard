// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// “Needs you”, first in the sidebar whatever it lists: what waits in all the projects.
import type { ReactElement } from 'react';
import { appValue } from '../../app/shell/state';
import { useValue } from '../../state/useStore';
import { useSettled } from '../confirmations/answer-guards';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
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

export function NeedsYou(): ReactElement {
  const isFolded = useValue(needsFolded);
  const read = useEveryNeed(useProjects());
  const needs = read ?? [];
  const keys = needs.map((need) => `${need.projectId}:${need.from}:${need.row.key}`);
  const settled = useSettled(keys.join());
  const [first] = needs;
  return (
    <section className={first ? 'needs has-needs' : 'needs'} aria-label="Needs you">
      {first ? <NeedsHead count={needs.length} isFolded={isFolded} first={first.row.text} /> : <h2 className="needs-head">Needs you</h2>}
      {read && !first ? <p className="needs-none">Nothing needs you</p> : null}
      {first && !isFolded ? (
        <ul className="needs-list">
          {needs.map((need, i) => (
            <NeedCard key={keys[i]} need={need} settled={settled} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
