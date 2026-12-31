// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// On a session's row: "orders.ts also changed by Refactor". A warning, never a block.
import { useEffect } from 'react';
import type { ReactElement } from 'react';
import { conflictSentence } from '../../../../shared/src/agents-quality-checks';
import { useValue } from '../../state/useStore';
import { fileConflicts, watchFileConflicts } from './file-conflicts';

export function FileConflictMark({ sessionId }: Readonly<{ sessionId: string }>): ReactElement | null {
  useEffect(() => watchFileConflicts(), []);
  const found = useValue(fileConflicts)[sessionId];
  const [first] = found ?? [];
  if (!found || !first) return null;
  const rest = found.length - 1;
  return (
    <span className="agp-conflict" title={found.map((one) => `${conflictSentence(one)} (${one.path})`).join('\n')}>
      {conflictSentence(first)}
      {rest ? ` +${rest}` : ''}
    </span>
  );
}
