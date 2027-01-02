// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Sheet, type SheetOption } from '@/components/Sheet';
import { TextPrompt } from '@/components/TextPrompt';
import { act } from '@/projects/queries';
import { runAction } from '@/session-extras/run';
import type { Session } from '@/sessions/model';
import { request } from '@/store/connection';

const move = (session: Session, projectId: string | null, trackId: string | null) => request('set-session-assignment', [session.sessionId, projectId, trackId]);

/** A new track of the session's own project, and the session in it. */
async function moveToNewTrack(session: Session, name: string): Promise<unknown> {
  const { track } = await act<{ track: { id: string } }>('create-track', [session.projectId, { name }]);
  return move(session, session.projectId!, track.id);
}

/** "Move to project…": the projects and their tracks, a new track of its own project, or none. */
export function MovePicker({ session, onClose }: { session: Session | null; onClose: () => void }) {
  const tree = useQuery({
    queryKey: ['project-tree'],
    queryFn: () => request('get-project-tree', [false]),
    enabled: !!session,
  });
  // The session a track is being named for: the list is closed by then.
  const [naming, setNaming] = useState<Session | null>(null);
  const options: SheetOption[] = [];
  if (session) {
    const file = (projectId: string | null, trackId: string | null) => void runAction(move(session, projectId, trackId));
    for (const project of (tree.data?.projects || []).filter((p) => p.status !== 'done')) {
      const here = session.projectId === project.id && !session.trackId;
      options.push({ label: project.name, hint: here ? 'current' : undefined, onPress: () => file(project.id, null) });
      for (const track of (project.tracks || []).filter((t) => t.status !== 'done')) {
        const current = session.trackId === track.id;
        options.push({ label: `${project.name} › ${track.name}`, hint: current ? 'current' : undefined, onPress: () => file(project.id, track.id) });
      }
      if (session.projectId === project.id) options.push({ label: 'New track from here…', hint: `in ${project.name}`, onPress: () => setNaming(session) });
    }
    if (session.projectId) options.push({ label: 'Remove from its project', hint: 'stays in the Sessions list', destructive: true, onPress: () => file(null, null) });
  }
  return (
    <>
      <Sheet visible={!!session} title={tree.isLoading ? 'Loading projects…' : options.length ? 'Move to' : 'No projects on this computer yet'} options={options} onClose={onClose} />
      <TextPrompt
        visible={!!naming}
        title="New track"
        placeholder="Build"
        confirm="Create"
        onClose={() => setNaming(null)}
        onSubmit={(name) => {
          if (naming && name) void runAction(moveToNewTrack(naming, name));
        }}
      />
    </>
  );
}
