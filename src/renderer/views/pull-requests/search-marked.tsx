// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search's marked text as a React component: the same markup as
// prMarkHtml (search.ts): plain text, and each found piece in <mark class="pr-hit">.
import { Fragment, type ReactElement } from 'react';
import { prMarkPieces, type MaybeSearch } from './search';

export type MarkedProps = {
  text: unknown;
  search: MaybeSearch;
  /** Mark all of the text (a file a pattern found). */
  whole?: boolean;
};

export function Marked({ text, search, whole = false }: Readonly<MarkedProps>): ReactElement {
  const pieces = prMarkPieces(text, search, { whole });
  return (
    <>
      {pieces.map((piece, i) =>
        piece.hit ? (
          <mark key={i} className="pr-hit">
            {piece.text}
          </mark>
        ) : (
          <Fragment key={i}>{piece.text}</Fragment>
        ),
      )}
    </>
  );
}
