// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// “Needs you”, first in the sidebar whatever it lists: what waits in all the projects.
import type { ReactElement } from 'react';
import { appValue } from '../../app/shell/state';
import { useValue } from '../../state/useStore';
import { useSettled } from '../confirmations/answer-guards';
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

export function NeedsYou(): ReactElement {
  const needs = useEveryNeed(useProjects());
  const keys = (needs ?? []).map((need) => `${need.projectId}:${need.from}:${need.row.key}`);
  const settled = useSettled(keys.join());
  return (
    <section className={needs?.length ? 'needs has-needs' : 'needs'} aria-label="Needs you">
      <h2 className="needs-head">Needs you {needs?.length ? <span className="needs-count">{needs.length}</span> : null}</h2>
      {needs?.length === 0 ? <p className="needs-none">Nothing needs you</p> : null}
      {needs?.length ? (
        <ul className="needs-list">
          {needs.map((need, i) => (
            <NeedCard key={keys[i]} need={need} settled={settled} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
