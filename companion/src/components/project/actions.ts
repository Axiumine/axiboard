// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { skippedStarts, type Project, type Schedule, type Track } from '@/projects/model';
import { useConnection } from '@/store/connection';
import type { SheetOption } from '../Sheet';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';

/** A name being typed: the project's, a track's, or a new track's. */
export type Rename = { kind: 'project' | 'track' | 'new-track'; id: string; name: string };

/** Call the computer, tell the user if it failed, and read the project again. */
export type Run = (method: RemoteMethod, params: unknown[], after?: () => void) => Promise<void>;

export function trackOptions(project: Project, track: Track, run: Run, setRename: (r: Rename) => void): SheetOption[] {
  return [
    { label: 'New session here…', onPress: () => router.push({ pathname: '/new', params: { target: `t:${track.id}` } }) },
    { label: 'Rename…', onPress: () => setRename({ kind: 'track', id: track.id, name: track.name }) },
    track.status === 'done' ? { label: 'Reopen', onPress: () => run('update-track', [track.id, { status: 'active' }]) } : { label: 'Mark as done', onPress: () => run('update-track', [track.id, { status: 'done' }]) },
    {
      label: 'Delete track…',
      destructive: true,
      onPress: () =>
        Alert.alert(`Delete “${track.name}”?`, `Its sessions stay in ${project.name}.`, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: () => run('delete-track', [track.id, { archiveSessions: false }]) },
        ]),
    },
  ];
}

/** Run now starts a session on the computer and shows nothing of it here: say so. A refusal is said by who asked. */
export function sayStarted(name: string): void {
  Alert.alert('Started', `A new session runs “${name}”.`);
}

/** "Skipped starts…", for a task that did not start at some of its times: why, the latest first. */
export function skippedOptions(schedule: Schedule): SheetOption[] {
  return schedule.skips?.length ? [{ label: 'Skipped starts…', onPress: () => Alert.alert(`“${schedule.name}” did not start`, skippedStarts(schedule).join('\n\n')) }] : [];
}

export function scheduleOptions(project: Project, schedule: Schedule, run: Run): SheetOption[] {
  return [
    {
      label: 'Run now',
      onPress: () =>
        run('run-schedule', [schedule.id], () => {
          sayStarted(schedule.name);
          useConnection.getState().refreshLive();
        }),
    },
    ...skippedOptions(schedule),
    { label: 'Edit…', onPress: () => router.push({ pathname: '/schedule', params: { projectId: project.id, id: schedule.id } }) },
    { label: schedule.enabled ? 'Pause' : 'Resume', onPress: () => run('update-schedule', [schedule.id, { enabled: !schedule.enabled }]) },
    {
      label: 'Delete…',
      destructive: true,
      onPress: () =>
        Alert.alert(`Delete “${schedule.name}”?`, 'Sessions it already started are kept.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: () => run('delete-schedule', [schedule.id]) },
        ]),
    },
  ];
}
