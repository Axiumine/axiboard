// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/agents/routes';
import { AskScreen } from '@/components/agents/ask/AskScreen';

export default function AskRoute() {
  const params = useLocalSearchParams<{ profileId?: string; sessionId?: string; projectId?: string; actionId?: string }>();
  return <AskScreen profileId={idParam(params.profileId)} sessionId={idParam(params.sessionId)} projectId={idParam(params.projectId)} actionId={idParam(params.actionId)} />;
}
