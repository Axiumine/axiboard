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
import { PageButton, PageHeader } from '@/components/page/PageHeader';
import { colors } from '@/theme';

/** The computer's agents. With a computer that does not let them be made from here, they are made on it. `page`: it is the Agents of the phone's bar. */
export default function AgentsScreen({ page = false }: { page?: boolean }) {
  const canEdit = useCanEditAgents();
  const add = canEdit ? () => <HeaderButton icon="add" label="New" variant="primary" accessibilityLabel="New agent" onPress={openNewAgent} /> : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {page ? <PageHeader title="Agents">{canEdit ? <PageButton icon="add" label="New agent" onPress={openNewAgent} /> : null}</PageHeader> : <Stack.Screen options={{ title: 'Agents', headerRight: add }} />}
      <ConnectionBanner />
      {canEdit ? <AgentList /> : <AgentListReadOnly />}
    </View>
  );
}
