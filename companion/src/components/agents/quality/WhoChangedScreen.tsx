// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who changed a file: the sessions that wrote it, their agent and pull requests, and Ask why.
import { Stack } from 'expo-router';
import { Linking, Pressable, StyleSheet, Text } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { useHandoff } from '@/agents/handoff';
import { useStartableAgents } from '@/agents/quality/useStartableAgents';
import { openAsk } from '@/agents/routes';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { useCapability } from '@/store/connection';
import { colors } from '@/theme';
import { changedFileName, editsText, NO_SESSION_CHANGED, WHO_CHANGED, WHO_CHANGED_NOTE, whyChangedQuestion } from '@axiboard/shared/agents-quality-checks';
import type { FileSession } from '@axiboard/shared/remote/dto-agents-checks';
import { Card, Message, Page, styles, Waiting } from './parts';

function PullRequest({ url }: { url: string }) {
  const open = () => {
    if (url.startsWith('https://')) Linking.openURL(url).catch(() => {});
  };
  return (
    <Pressable onPress={open} style={local.link} accessibilityRole="link" accessibilityLabel={url}>
      <Text style={local.linkText}>{url.replace('https://', '')}</Text>
    </Pressable>
  );
}

function Row({ row, onAsk }: { row: FileSession; onAsk: (() => void) | null }) {
  return (
    <Card>
      <Text style={styles.title}>{row.title}</Text>
      <Text style={styles.note}>{[row.agent?.name, row.cli, editsText(row), new Date(row.at).toLocaleString()].filter(Boolean).join(' · ')}</Text>
      {row.pullRequests.map((url) => (
        <PullRequest key={url} url={url} />
      ))}
      {row.canAsk && onAsk ? <FactoryButton label="Ask why" accessibilityLabel={`Ask why: ${row.title}`} onPress={onAsk} /> : null}
    </Card>
  );
}

function Sessions({ filePath }: { filePath: string }) {
  const name = changedFileName(filePath);
  const read = useAgentRead('get-file-sessions', [filePath]);
  const { startable } = useStartableAgents();
  const canAsk = useCapability('prepare-agent-ask');
  // Its own agent answers when it still can: else Ask opens on another, as for a session without one.
  const ask = (row: FileSession) => {
    const own = startable.find((agent) => agent.id === row.agent?.id);
    openAsk({ sessionId: row.sessionId, ...(own ? { profileId: own.id } : {}), text: { question: whyChangedQuestion(name) } });
  };
  return (
    <Page>
      <Stack.Screen options={{ title: `Who changed ${name}` }} />
      <Text style={styles.note}>{WHO_CHANGED_NOTE}</Text>
      {!read.data || read.error ? <Waiting read={read} /> : null}
      {read.data?.length === 0 ? <Text style={styles.text}>{NO_SESSION_CHANGED}</Text> : null}
      {read.data?.map((row) => (
        <Row key={row.sessionId} row={row} onAsk={canAsk ? () => ask(row) : null} />
      ))}
    </Page>
  );
}

export function WhoChangedScreen() {
  const file = useHandoff('whoChanged');
  return file ? <Sessions filePath={file.filePath} /> : <Message text={`Open a file's menu and choose ${WHO_CHANGED} again.`} />;
}

const local = StyleSheet.create({
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { color: colors.accent, fontSize: 13 },
});
