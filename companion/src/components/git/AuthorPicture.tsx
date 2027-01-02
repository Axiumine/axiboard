// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The picture of a commit's author, as the computer finds it, where "Fetch avatars" is on.
import { useQuery } from '@tanstack/react-query';

import { Avatar } from '@/components/pulls/Avatar';
import { request, useConnection } from '@/store/connection';

/** Every picture read, to be asked again once the computer's cache is emptied. */
export const PICTURES = ['git-avatar'] as const;

/** The repository whose settings say where a picture is looked for. */
export type PictureSource = { projectId: string; folder: string };

/** `name` gives the letter that stands for who has no picture. */
export function AuthorPicture({ projectId, folder, email, name, size = 14 }: PictureSource & { email: string; name: string; size?: number }) {
  const online = useConnection((s) => s.status.state === 'online');
  const address = email.trim().toLowerCase();
  const read = useQuery({
    queryKey: [...PICTURES, projectId, folder, address],
    queryFn: () => request('read-git-graph-avatar', [projectId, folder, address]),
    enabled: online && !!address && address.length <= 320,
    staleTime: Infinity,
  });
  return <Avatar login={name || address} url={read.data?.picture ?? null} size={size} />;
}
