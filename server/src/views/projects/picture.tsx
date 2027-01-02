// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's picture in a few cells. The small ones are drawn only where the terminal draws pictures (Kitty graphics or
// Sixel): in half blocks two cells say nothing, and the project's mark stands there instead.
import { resolveImageRenderProtocol } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useMemo, type ReactNode } from 'react';
import type { Project } from '@axiboard/shared/remote/dto';
import { useLoaded } from '../../ui/hooks';
import { usePicturesOff, WholeImage } from '../../ui/picture';

type Pictured = Pick<Project, 'id' | 'icon'>;

export function useDrawsPictures(): boolean {
  const renderer = useRenderer();
  const off = usePicturesOff();
  return !off && resolveImageRenderProtocol('auto', renderer.capabilities, renderer.resolution !== null) !== 'blocks';
}

/** The bytes of its picture (a PNG); null while it is read, and for a project with none. */
function useProjectIcon({ id, icon }: Pictured): Uint8Array | null {
  const loaded = useLoaded(`project-icon:${id}:${String(icon)}`, async (link) => (icon && link.has('get-project-icon') ? (await link.request('get-project-icon', id)).dataUrl : null));
  const url = loaded.data;
  return useMemo(() => (url ? new Uint8Array(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')) : null), [url]);
}

/** The picture, or the room it takes while it is read. */
export function ProjectPicture({ project, width, height }: Readonly<{ project: Pictured; width: number; height: number }>): ReactNode {
  const bytes = useProjectIcon(project);
  return (
    <box width={width} height={height} flexShrink={0}>
      {bytes ? <WholeImage bytes={bytes} width={width} height={height} /> : null}
    </box>
  );
}
