// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pictures of a pull request's description, comments and review comments: "i" shows them. A hidden comment's text is
// not shown, so its pictures are not read either.
import { useKeys } from '../../ui/hooks';
import type { Over } from '../forges/over';
import { picturesInHtml } from '../forges/pictures';
import { usePictures } from '../forges/picture-view';
import type { PullEntry } from './pull-entries';

export function usePullPictures(over: Over, focused: boolean, entries: readonly PullEntry[]): void {
  const show = usePictures(over);
  const written = entries.flatMap((entry) => [...(entry.message ? [entry.message] : []), ...(entry.thread?.comments ?? [])]);
  const pictures = picturesInHtml(written.map((one) => (one.minimized ? '' : one.bodyHtml)).join(''));
  useKeys(focused && !over.drawn, pictures.length ? [{ key: 'i', label: 'pictures', run: () => show(pictures) }] : []);
}
