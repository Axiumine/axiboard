// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { paint } from '@/app-theme/active';
import { request, useConnection } from '@/store/connection';

// The desktop's default palette (git-graph-service.js graphColours), until its preferences arrive.
const DEFAULT_COLOURS = [
  '#69c47c', '#df7180', '#e0aa63', '#8992dc',
  '#5fb3d9', '#c77dd1', '#9fd15a', '#e08fb0',
  '#6fa8e0', '#d1a5e0', '#7fd1b8', '#e0c05f',
];

/** The colours of the graph's lanes: `theirs` are the ones the user chose on the computer. */
export const palette = (theirs: readonly string[] | undefined): string[] => (theirs?.length ? theirs.map((color) => paint(color)) : DEFAULT_COLOURS);

/** Those of the History, for what is drawn outside of it. */
export function useLaneColours(): string[] {
  const online = useConnection((s) => s.status.state === 'online');
  const { data } = useQuery({
    queryKey: ['git-graph-preferences'],
    queryFn: () => request<{ preferences?: { graphColours?: string[] } }>('get-git-graph-global-preferences'),
    enabled: online,
  });
  return palette(data?.preferences?.graphColours);
}
