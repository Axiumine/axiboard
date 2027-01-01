// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/agents/routes';
import { SquadScreen } from '@/components/agents/squads/SquadScreen';

export default function SquadRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <SquadScreen id={idParam(id)} />;
}
