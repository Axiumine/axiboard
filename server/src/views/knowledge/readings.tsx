// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a tab with two reads says over its list: which one is on its way, and what failed.
import type { ReactNode } from 'react';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';

interface Reading {
  readonly loading: boolean;
  readonly error: string | null;
}

interface ReadingsProps {
  /** What the tab shows as it opens, read by itself; `shown` once there is something of it to show. */
  readonly first: Reading;
  readonly shown: boolean;
  readonly firstText: string;
  /** What the user asks for after. */
  readonly after: Reading;
  readonly thenText: string;
}

export function Readings({ first, shown, firstText, after, thenText }: ReadingsProps): ReactNode {
  return (
    <>
      {first.loading && !shown ? <Message text={firstText} /> : null}
      {after.loading ? <Message text={thenText} /> : null}
      {first.error ? <Message text={plainText(first.error)} tone="danger" /> : null}
      {after.error ? <Message text={after.error} tone="danger" /> : null}
    </>
  );
}
