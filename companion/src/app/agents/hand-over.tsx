// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/agents/routes';
import { HandOverScreen } from '@/components/agents/away/HandOverScreen';

export default function HandOverRoute() {
  const params = useLocalSearchParams<{ projectId?: string; profileId?: string }>();
  return <HandOverScreen projectId={idParam(params.projectId)} profileId={idParam(params.profileId)} />;
}
