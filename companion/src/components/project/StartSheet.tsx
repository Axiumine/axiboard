// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { BUILD_LABEL, buildRequest } from '@/factory/mark-model';
import { useFactoryMarks } from '@/factory/mark-queries';
import { useFactorySend } from '@/factory/queries';
import { launchTarget, type Project } from '@/projects/model';
import { useOpenSession } from '@/projects/open-session';
import { request, useConnection } from '@/store/connection';
import { Sheet, type SheetOption } from '../Sheet';

/** What to start and why: a phase, an item or a todo of the project's plan. */
export type StartRequest = {
  title: string;
  prompt: string;
  planItem: { file: 'plan' | 'todos'; itemText: string };
  /** The factory's key of the item, when the factory could build it (it is on and no job works on it): the sheet then offers "Build with the factory". */
  factoryKey?: string | null;
};

/**
 * Start a session on part of the plan, in the project or one of its tracks,
 * with any CLI the computer has, the way the desktop's "Start a session on
 * this" menu does.
 */
export function StartSheet({ project, start, onClose }: { project: Project; start: StartRequest | null; onClose: () => void }) {
  const openInTab = useOpenSession();
  const online = useConnection((s) => s.status.state === 'online');
  const refreshLive = useConnection((s) => s.refreshLive);
  const harnesses = useQuery({ queryKey: ['harnesses'], queryFn: () => request('get-harnesses'), enabled: online });
  const clis = (harnesses.data || []).filter((h) => h.enabled);
  const factory = useFactoryMarks(project.id);
  const { send } = useFactorySend(project.id);

  const launch = async (trackId: string | null, runtime: string) => {
    if (!start) return;
    const track = project.tracks.find((t) => t.id === trackId) || null;
    try {
      const result = await request<{ sessionId?: string; error?: string }>('launch-session', [
        {
          mode: 'new',
          ...launchTarget(project, track),
          runtime,
          initialPrompt: start.prompt,
          planItem: start.planItem,
        },
      ]);
      if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
      await refreshLive();
      openInTab(result.sessionId, 'terminal');
    } catch (err: any) {
      Alert.alert('Could not start the session', err.message);
    }
  };

  const places = [{ id: null as string | null, name: project.name }, ...project.tracks.filter((t) => t.status !== 'done').map((t) => ({ id: t.id as string | null, name: t.name, cli: t.cli }))];
  const options: SheetOption[] = [];
  // First, as the desktop's menu has it: the factory builds the item, in its own worktree, to a pull request.
  if (start?.factoryKey && factory) {
    const key = start.factoryKey;
    options.push({
      label: BUILD_LABEL,
      hint: 'factory',
      onPress: () => {
        void send(buildRequest(key, factory));
      },
    });
  }
  for (const place of places) {
    for (const cli of clis.length ? clis : [{ id: 'claude', label: 'Claude' }]) {
      options.push({ label: `${cli.label} in ${place.name}`, hint: place.id ? 'track' : 'project', onPress: () => launch(place.id, cli.id) });
    }
  }
  return <Sheet visible={!!start} title={start ? `Start a session on “${start.title}”` : ''} options={options} onClose={onClose} />;
}
