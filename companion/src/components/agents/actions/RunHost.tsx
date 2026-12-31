// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { usePathname } from 'expo-router';
import { useEffect } from 'react';

import { runWithText, useActionRun } from '@/agents/actions/run';
import { Sheet } from '@/components/Sheet';
import { TextPrompt } from '@/components/TextPrompt';

const PLACE = /^\/(project|session)\/([^/]+)/;

/** Over every screen: says where the user is to a run, asks the text it works on, and which project when the screen is of none. */
export function RunHost() {
  const path = usePathname();
  const choosing = useActionRun((s) => s.choosing);
  const asking = useActionRun((s) => s.asking);
  useEffect(() => {
    const [, kind, id] = PLACE.exec(path) ?? [];
    useActionRun.setState({ place: kind === 'project' ? { projectId: id } : kind === 'session' ? { sessionId: id } : {} });
  }, [path]);
  if (asking) return <TextPrompt visible multiline title={`Text for ${asking.action.name}`} confirm="Run" autoCapitalize="none" canSubmit={(text) => !!text.trim()} onSubmit={(text) => runWithText(asking, text)} onClose={() => useActionRun.setState({ asking: null })} />;
  if (!choosing) return null;
  const options = choosing.projects.map((project) => ({ label: project.name, onPress: () => choosing.pick(project) }));
  return <Sheet visible title={choosing.head} options={options} onClose={() => useActionRun.setState({ choosing: null })} />;
}
