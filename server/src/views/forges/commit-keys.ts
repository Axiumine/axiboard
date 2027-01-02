// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of a list of commits: the hash and the address of the one under the cursor, to copy.
import { useState } from 'react';
import { useCopy } from '../../ui/clipboard';
import { useKeys } from '../../ui/hooks';

interface CommitKeys<T> {
  readonly items: readonly T[];
  readonly focused: boolean;
  readonly hashOf: (item: T) => string;
  readonly copyAddress: (item: T) => void;
}

/** Offers `y` and `shift+y` on the commit under the cursor. What it answers tells it where the cursor is. */
export function useCommitKeys<T>({ items, focused, hashOf, copyAddress }: CommitKeys<T>): (item: T) => void {
  const copy = useCopy();
  const [selected, setSelected] = useState<string>();
  const at = Math.max(
    0,
    items.findIndex((item) => hashOf(item) === selected),
  );
  useKeys(
    focused,
    items.slice(at, at + 1).flatMap((item) => [
      { key: 'y', label: 'copy hash', run: () => copy(hashOf(item)) },
      { key: 'shift+y', label: 'copy address', run: () => copyAddress(item) },
    ]),
  );
  return (item) => setSelected(hashOf(item));
}
