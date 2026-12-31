// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { idParam, learnModeParam } from '@/agents/routes';
import { LearnScreen } from '@/components/agents/learn/LearnScreen';
import { CannotOpen } from '@/components/agents/NotHereYet';

export default function LearnRoute() {
  const params = useLocalSearchParams<{ mode?: string; sessionId?: string; profileId?: string; projectId?: string; phaseId?: string }>();
  const mode = learnModeParam(params.mode);
  if (!mode) return <CannotOpen title="Learn" />;
  return <LearnScreen mode={mode} sessionId={idParam(params.sessionId)} profileId={idParam(params.profileId)} projectId={idParam(params.projectId)} phaseId={idParam(params.phaseId)} />;
}
