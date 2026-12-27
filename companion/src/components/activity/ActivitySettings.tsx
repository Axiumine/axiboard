// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert } from 'react-native';

import { INDEX_OFF_CONFIRM, needsConfirm, settingRows } from '@/activity/model';
import { saveActivitySetting, useActivitySettings, useActivitySupported, useMemoryUpdates } from '@/activity/queries';
import { SwitchRow } from '@/components/form';
import type { Project } from '@/projects/model';
import type { ActivityUse } from '@axiboard/shared/activity-types';
import { Section } from '../project/Section';
import { Failure } from './ActivityParts';

/**
 * The switches of a project's activity, in its Settings tab, as the desktop lists them. They save at once; turning the index
 * off, which deletes what is kept of the project, asks first, and turns the others off with it. Nothing on a computer without the tab.
 */
export function ActivitySettings({ project }: { project: Project }) {
  const supported = useActivitySupported();
  const memoryUpdates = useMemoryUpdates();
  const query = useActivitySettings(project.id);
  const [error, setError] = useState<unknown>(null);
  const settings = query.data;
  if (!supported) return null;

  const change = async (use: ActivityUse, on: boolean) => {
    setError(null);
    try {
      await saveActivitySetting(project.id, use, on);
    } catch (err) {
      setError(err);
    }
  };
  const choose = (use: ActivityUse, on: boolean) => {
    if (!needsConfirm(use, on)) {
      void change(use, on);
      return;
    }
    Alert.alert(INDEX_OFF_CONFIRM.title, INDEX_OFF_CONFIRM.message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: INDEX_OFF_CONFIRM.confirm,
        style: 'destructive',
        onPress: () => {
          void change(use, on);
        },
      },
    ]);
  };

  return (
    <Section title="Activity">
      {settings ? settingRows(settings, memoryUpdates).map(({ use, label, hint, on, disabled }) => <SwitchRow key={use} label={label} help={hint} value={on && !disabled} disabled={disabled} onChange={(value) => choose(use, value)} />) : null}
      <Failure error={error ?? query.error} />
    </Section>
  );
}
