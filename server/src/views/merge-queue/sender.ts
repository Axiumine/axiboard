// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who sent a commit to the queue: the session by its title, as the desktop names it, else by its name in its squad.
import type { QueueItem } from '@axiboard/shared/remote/dto-merge-queue';
import { cleanDisplayName } from '@axiboard/shared/session-rows';
import { useLoaded } from '../../ui/hooks';

export function useSender(): (item: QueueItem) => string {
  const sessions = useLoaded('queue-sessions', async (link) => (await link.request('get-projects', false)).flatMap((folder) => folder.sessions), ['projects-changed']);
  return ({ sessionId, sender }) => {
    const session = sessions.data?.find((one) => one.sessionId === sessionId);
    return cleanDisplayName(session?.name || session?.aiTitle || session?.summary) || sender || 'a session';
  };
}
