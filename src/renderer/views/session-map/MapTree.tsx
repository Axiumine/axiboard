// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map as a tree: the same cards in an indented list, for who reads them better one under the other.
import { useEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import { byProject } from '../../../../shared/src/session-map/layout';
import type { SeenNode, SeenRoot } from '../../../../shared/src/session-map/filters';
import { originSentence } from '../../../../shared/src/session-map/words';
import { present } from '../../../common/present';
import { MapCard, ProjectName } from './MapCard';
import { isFaint } from './MapCanvas';
import type { Lit } from './MapCanvas';

function Branch({ seen, lit }: Readonly<{ seen: SeenNode; lit: Lit }>): ReactElement {
  return (
    <li>
      <MapCard seen={seen} isFaint={isFaint(seen, lit)} isChosen={seen.node.id === lit.chosen} />
      {seen.children.length ? (
        <ul>
          {seen.children.map((child) => (
            <Branch key={child.node.id} seen={child} lit={lit} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function MapTree({ roots, lit }: Readonly<{ roots: readonly SeenRoot[]; lit: Lit }>): ReactElement {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (lit.chosen)
      present(list.current, 'tree of the session map')
        .querySelector(`[data-card="${CSS.escape(lit.chosen)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
  }, [lit.chosen]);
  return (
    <div className="smap-tree" ref={list}>
      {byProject(roots).map(({ project, roots: own }) => (
        <section key={project.id ?? ''}>
          <h3>
            <ProjectName project={project} size={24} />
          </h3>
          {own.map((root) => (
            <div key={root.seen.node.id}>
              <p className="smap-from">{originSentence(root)}</p>
              <ul className="smap-root">
                <Branch seen={root.seen} lit={lit} />
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
