// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of lines a consent or a change of level shows: the points, and the titled blocks under them (the risks of L3).
import type { ReactElement } from 'react';
import type { TextBlock } from '../../../../shared/src/factory-consent-text';

export function Points({ points }: Readonly<{ points: readonly string[] }>): ReactElement {
  return (
    <ul className="fx-points">
      {points.map((point) => (
        <li key={point}>{point}</li>
      ))}
    </ul>
  );
}

/** Each block under its own title, in the order given. */
export function TextBlocks({ blocks }: Readonly<{ blocks: readonly TextBlock[] }>): ReactElement {
  return (
    <>
      {blocks.map((block) => (
        <div key={block.title}>
          <p className="fx-consent-intro">{block.title}</p>
          <Points points={block.points} />
        </div>
      ))}
    </>
  );
}
