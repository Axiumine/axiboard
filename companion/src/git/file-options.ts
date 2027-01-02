// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a long press on a file of a commit, or of a comparison, offers: the menu of the file in the desktop's Git Graph.
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';

import type { SheetOption } from '@/components/Sheet';
import type { FileChange } from './compare';
import type { CodeReview } from './useCodeReview';

export type FileOfRecord = {
  projectId: string;
  folder: string;
  file: Pick<FileChange, 'path' | 'status'>;
  /** The two sides of the change: `to` is null for the working tree. */
  from: string;
  to: string | null;
  /** The commit it is of, for the page of the file at that revision. */
  detail: string;
};

const copy = (text: string) => () => {
  Clipboard.setStringAsync(text).catch(() => {});
};

export type FileActions = {
  /** Opens the change itself. */
  onDiff: () => void;
  /** Puts the file back as it was at the commit, for the file of one commit. */
  onReset?: () => void;
  /** The Code Review the file is in: one opened from here counts as read. */
  review?: CodeReview | null;
};

export function fileOptions({ projectId, folder, file, from, to, detail }: FileOfRecord, { onDiff, onReset, review }: FileActions): SheetOption[] {
  const { path } = file;
  const gone = file.status === 'deleted';
  const isReviewed = review?.reviewed?.has(path);
  const go = (to: Parameters<typeof router.push>[0]) => () => {
    review?.seen(path);
    router.push(to);
  };
  return [
    { label: 'View Diff', onPress: onDiff },
    ...(to && !gone ? [{ label: 'View File at this Revision', onPress: go({ pathname: '/file-at-revision', params: { projectId, folder, path, revision: to, detail } }) }] : []),
    ...(to ? [{ label: 'View Diff with Working File', onPress: go({ pathname: '/diff', params: { projectId, folder, path, from } }) }] : []),
    ...(gone ? [] : [{ label: 'Open File', onPress: go({ pathname: '/file', params: { root: folder, path } }) }]),
    ...(review?.reviewed ? [{ label: isReviewed ? 'Mark as Not Reviewed' : 'Mark as Reviewed', onPress: () => void review.mark(path, !isReviewed) }] : []),
    ...(onReset ? [{ label: 'Reset File to this Revision…', destructive: true, onPress: onReset }] : []),
    { label: 'Copy Absolute File Path', onPress: copy(`${folder}/${path}`) },
    { label: 'Copy Relative File Path', onPress: copy(path) },
  ];
}
