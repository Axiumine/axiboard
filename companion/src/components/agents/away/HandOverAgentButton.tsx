// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import { openHandOver } from '@/agents/routes';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { useCapability } from '@/store/connection';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { whyNotStartable } from '@axiboard/shared/agents-actions-model';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';

/** "Hand over tonight" in the head of an agent's page. */
export function HandOverAgentButton({ profile }: { profile: AgentProfile }) {
  const supported = useCapability('hand-over-tonight');
  if (!supported) return null;
  const press = () => {
    const why = whyNotStartable(profile);
    if (why) Alert.alert(why);
    else openHandOver({ profileId: profile.id });
  };
  return <FactoryButton label={AWAY_WORDS.handOver} onPress={press} />;
}
