// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import { queryClient } from '@/remote/query';
import { onDesktopEvent, request, useCapability } from '@/store/connection';
import type { ListedDraft } from '@axiboard/shared/remote/dto-drafts';

const KEY = ['file-drafts'];

/** The files of the computer with text that is not saved, from its own editors and from the devices'. */
export function useFileDrafts(): readonly ListedDraft[] {
  const canList = useCapability('list-file-drafts');
  const drafts = useQuery({ queryKey: KEY, queryFn: () => request('list-file-drafts'), enabled: canList });
  useEffect(
    () =>
      onDesktopEvent((event, [id, state]) => {
        if (event !== 'file-draft-changed') return;
        // A draft is written all the time while somebody types: the list changes only when one comes or goes.
        const isListed = !!queryClient.getQueryData<ListedDraft[]>(KEY)?.some((draft) => draft.id === id);
        if ((state === 'dirty') !== isListed) void queryClient.invalidateQueries({ queryKey: KEY });
      }),
    [],
  );
  return (canList && drafts.data) || [];
}
