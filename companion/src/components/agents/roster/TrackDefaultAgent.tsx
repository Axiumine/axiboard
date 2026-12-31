// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The default agent of a track, in its block of the project's Settings tab.

import { useAgentDefaults } from '@/agents/queries';
import { useDefaultChoice } from '@/agents/roster/useRoleChoice';
import { useSavedDefault } from './ProjectDefaultAgent';
import { RolePick } from './RolePick';

export function TrackDefaultAgent({ projectId, trackId }: { projectId: string; trackId: string }) {
  const choice = useDefaultChoice('track', projectId, trackId, 'Project’s agent');
  const { defaults } = useAgentDefaults(projectId);
  const value = useSavedDefault(choice, 'track', trackId, defaults?.saved?.tracks[trackId]);
  return <RolePick value={value} title="Default agent of the track" label="Default agent" />;
}
