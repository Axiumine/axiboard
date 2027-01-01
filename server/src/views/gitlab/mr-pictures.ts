// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pictures of a merge request's description and comments: "i" shows them.
import type { GitlabProject, MergeRequestHead, MrTimelineItem } from '@axiboard/shared/remote/dto-gitlab';
import { useKeys } from '../../ui/hooks';
import type { Over } from '../forges/over';
import { picturesInMarkdown } from '../forges/pictures';
import { usePictures } from '../forges/picture-view';

/** What is written: the description, each comment and each comment of each thread. */
function textsOf(head: MergeRequestHead, items: readonly MrTimelineItem[]): string[] {
  const written = items.flatMap((item) => {
    if (item.kind === 'event') return [];
    return item.kind === 'note' ? [item.note.body] : item.notes.map((note) => note.body);
  });
  return [head.description, ...written];
}

interface Asked {
  readonly over: Over;
  readonly focused: boolean;
  /** The answer that named the project: its uploads hang from it. */
  readonly project: GitlabProject | undefined;
  readonly talk: { readonly head: MergeRequestHead; readonly items: readonly MrTimelineItem[] } | null;
}

export function useMrPictures({ over, focused, project, talk }: Asked): void {
  const show = usePictures(over);
  const base = project?.host && project.fullPath ? { host: project.host, path: project.fullPath } : null;
  const pictures = talk ? picturesInMarkdown(textsOf(talk.head, talk.items).join('\n\n'), base) : [];
  useKeys(focused && !over.drawn, pictures.length ? [{ key: 'i', label: 'pictures', run: () => show(pictures) }] : []);
}
