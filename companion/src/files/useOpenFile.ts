// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { onDesktopEvent, request, useCapability } from '@/store/connection';

import { draftPlace } from './drafts/place';
import { sourceKey, type FileSource } from './file-source';

/** While the file is on screen: `onChange` each time it changes on the computer's disk. */
export function useFileWatch(source: FileSource, onChange: () => void): void {
  // It goes with the connection, and so do the watches: they are asked for again when it is back.
  const canWatch = useCapability('watch-open-file');
  const place = draftPlace(source);
  const key = JSON.stringify(place);
  const now = useRef({ place, onChange });
  useEffect(() => {
    now.current = { place, onChange };
  });
  useEffect(() => {
    const { place: file } = now.current;
    if (!canWatch || !file) return;
    let id: string | null = null;
    let isLeft = false;
    const letGo = () => id !== null && void request('unwatch-open-file', [id]).catch(() => {});
    request('watch-open-file', [file])
      .then((answer) => {
        if (!answer.ok) return;
        ({ id } = answer);
        if (isLeft) letGo();
      })
      .catch(() => {});
    const stop = onDesktopEvent((event, [changed]) => {
      if (event === 'open-file-changed' && id !== null && changed === id) now.current.onChange();
    });
    return () => {
      isLeft = true;
      stop();
      letGo();
    };
  }, [canWatch, key]);
}

/**
 * What the marks beside the lines of a file are measured from, as in the desktop's editor: git's staged copy, or, for a file
 * git does not have, its text as it was opened. Null while it is not known, and with a computer that cannot say.
 * `text` is the file's text now: git's copy is looked at again when that changes.
 */
export function useMarksBase(source: FileSource, text: string | null): string | null {
  const canRead = useCapability('get-file-change-base');
  const place = draftPlace(source);
  const [opened, setOpened] = useState(text);
  if (opened === null && text !== null) setOpened(text);
  const staged = useQuery({
    queryKey: ['file-change-base', ...sourceKey(source), text],
    queryFn: async () => (await request('get-file-change-base', [place!])).base,
    enabled: canRead && !!place && text !== null,
    // A commit or a stage changes it with the file as it was.
    refetchOnMount: 'always',
    placeholderData: keepPreviousData,
  });
  return staged.data === undefined ? null : (staged.data ?? opened);
}
