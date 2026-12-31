// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack } from 'expo-router';
import { View } from 'react-native';

import { useCanEditAgents } from '@/agents/queries';
import { openNewAgent } from '@/agents/routes';
import { AgentList } from '@/components/agents/roster/AgentList';
import { AgentListReadOnly } from '@/components/agents/roster/AgentListReadOnly';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { HeaderButton } from '@/components/HeaderButton';
import { colors } from '@/theme';

/** The computer's agents. With a computer that does not let them be made from here, they are made on it. */
export default function AgentsScreen() {
  const canEdit = useCanEditAgents();
  const add = canEdit ? () => <HeaderButton icon="add" label="New" variant="primary" accessibilityLabel="New agent" onPress={openNewAgent} /> : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ title: 'Agents', headerRight: add }} />
      <ConnectionBanner />
      {canEdit ? <AgentList /> : <AgentListReadOnly />}
    </View>
  );
}
