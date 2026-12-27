// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { whenOf } from '@/activity/model';
import { memoryState, restoreMemory, startMemoryUpdate } from '@/activity/queries';
import type { Project } from '@/projects/model';
import { useOpenSession } from '@/projects/open-session';
import { useConnection } from '@/store/connection';
import { SAME_AS_COPIES, restoreMemoryText } from '@axiboard/shared/activity-text';
import { Section } from '../project/Section';
import { ActivityButton, Note, activityStyles } from './ActivityParts';

/** "Update memory.md" and, once there is a copy, "Restore memory.md", as the desktop's Activity bar has them. */
export function ActivityMemoryUpdates({ project }: { project: Project }) {
  const online = useConnection((s) => s.status.state === 'online');
  const openSession = useOpenSession();
  const [busy, setBusy] = useState<'update' | 'restore' | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const state = useQuery({ queryKey: ['activity', project.id, 'memory'], queryFn: () => memoryState(project.id), enabled: online });

  const run = async (which: 'update' | 'restore', job: () => Promise<void>) => {
    setBusy(which);
    setSaid(null);
    try {
      await job();
    } catch (err) {
      Alert.alert(which === 'update' ? 'The update did not start' : 'memory.md was not restored', (err as Error).message);
    }
    await state.refetch();
    setBusy(null);
  };
  const update = () => run('update', async () => openSession(await startMemoryUpdate(project.id)));
  const restore = () =>
    run('restore', async () => {
      // Read again, as the file may have changed since the button was drawn, then ask.
      const now = await memoryState(project.id);
      const copy = now.copy;
      if (!copy) {
        setSaid(SAME_AS_COPIES);
        return;
      }
      const put = () =>
        run('restore', async () => {
          const { saved } = await restoreMemory(project.id, copy.name, now.hash);
          setSaid(saved === null ? 'memory.md was restored.' : `memory.md was restored. What it held is in .axiboard-backup/${saved}.`);
        });
      Alert.alert('Restore memory.md?', restoreMemoryText(now.lines, copy.lines, whenOf(copy.at)), [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: () => {
            void put();
          },
        },
      ]);
    });

  return (
    <Section title="Project memory updates">
      <Note>A session proposes changes to memory.md, on your plan&apos;s quota. A copy is kept first.</Note>
      <View style={activityStyles.actions}>
        <ActivityButton
          label="Update memory.md"
          busy={busy === 'update'}
          onPress={() => {
            void update();
          }}
        />
        {(state.data?.copies ?? 0) > 0 ? (
          <ActivityButton
            label="Restore memory.md"
            busy={busy === 'restore'}
            onPress={() => {
              void restore();
            }}
          />
        ) : null}
      </View>
      {said ? <Note>{said}</Note> : null}
    </Section>
  );
}
