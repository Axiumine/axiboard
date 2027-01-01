// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a pipeline leads: its merge request, here or by its address, and its own address.
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { PipelineRow } from '@axiboard/shared/remote/dto-gitlab';
import { useShell } from '../../ui/hooks';
import type { MenuEntry } from '../forges/dialogs';

/** Opens a merge request of the repository in its own view. */
export function useOpenMr({ projectId, folder }: RepoRef): (iid: number) => void {
  const { navigation } = useShell();
  return (iid) => navigation.open('gitlab.mrs', { projectId, folder, focusOn: { iid: String(iid) } });
}

/** What a pipeline ran for: its merge request, else its branch or tag. */
export const ranOf = ({ mrIid, ref }: PipelineRow): string => (mrIid === null ? ref : `!${mrIid}`);

const mrAddress = (pipeline: string, iid: number): string => pipeline.replace(/\/-\/pipelines\/\d+$/, `/-/merge_requests/${iid}`);

interface PipelineLinks {
  readonly copy: (text: string) => boolean;
  readonly openMr: (iid: number) => void;
}

export function pipelineLinks({ copy, openMr }: PipelineLinks, { mrIid, webUrl }: PipelineRow): (MenuEntry | false)[] {
  return [mrIid !== null && { title: `Merge request !${mrIid}`, run: () => openMr(mrIid) }, mrIid !== null && !!webUrl && { title: "Copy the merge request's link", run: () => copy(mrAddress(webUrl, mrIid)) }, !!webUrl && { title: 'Copy link', run: () => copy(webUrl) }];
}
