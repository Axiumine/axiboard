// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The thing of a card opened without leaving the map: a session's chat or terminal, an agent's page, a file, a page's
// address.
import { useQuery } from '@tanstack/react-query';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCanEditAgents } from '@/agents/queries';
import { AgentPage } from '@/components/agents/roster/AgentPage';
import { AgentReadOnly } from '@/components/agents/roster/AgentReadOnly';
import { FileView } from '@/components/files/FileView';
import { SessionColumn } from '@/components/session/SessionColumn';
import type { FileSource } from '@/files/file-source';
import { listedFileHref } from '@/files/open-listed';
import { AreaWidth } from '@/layout/size';
import { copyText, isFile, isPage } from '@/session-map/open';
import { nodeTitle } from '@/session-map/words';
import { useScreenShown } from '@/layout/shown';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { MapNode } from '@axiboard/shared/session-map/types';

function Note({ text }: { text: string }) {
  return <Text style={styles.note}>{text}</Text>;
}

/** Where the computer has the file, then the app's viewer on it. */
function File({ path }: { path: string }) {
  const place = useQuery({ queryKey: ['session-map-file', path], queryFn: () => listedFileHref(path) });
  if (!place.data) return <ActivityIndicator color={colors.accent} style={styles.note} />;
  const { params } = place.data as unknown as { params: { root?: string; path?: string; listed?: string } };
  const source: FileSource = params.listed ? { kind: 'listed', filePath: params.listed } : { kind: 'project', root: params.root!, path: params.path! };
  return <FileView key={path} source={source} inline />;
}

function Page({ address }: { address: string }) {
  return (
    <View style={styles.page}>
      <Text style={styles.address} selectable>
        {address}
      </Text>
      <Text style={styles.note}>The page is served on the computer. This address works in a browser there.</Text>
      <Pressable onPress={() => copyText(address)} style={styles.button} accessibilityRole="button">
        <Text style={styles.buttonText}>Copy address</Text>
      </Pressable>
    </View>
  );
}

function Agent({ id }: { id: string | null }) {
  const canRead = useCapability('get-agent-page');
  const canEdit = useCanEditAgents();
  if (!id) return <Note text="This agent was deleted." />;
  if (canEdit) return <AgentPage key={id} id={id} />;
  return canRead ? <AgentReadOnly key={id} id={id} /> : <Note text="This computer cannot show the agent here." />;
}

/** A fork or a new id of a session takes the panel. */
function Session({ id, shown }: { id: string; shown: boolean }) {
  const [current, setCurrent] = useState(id);
  return <SessionColumn key={current} id={current} back={false} shown={shown} onScreen={shown} options={[]} onOpen={setCurrent} onIdChange={setCurrent} />;
}

function Content({ node }: { node: MapNode }) {
  const shown = useScreenShown();
  if (node.kind === 'session') return <Session key={node.id} id={node.id} shown={shown} />;
  if (node.kind === 'question') return <Agent id={node.question.agent.id} />;
  if (isFile(node)) return <File path={node.thing.place} />;
  if (isPage(node)) return <Page address={node.thing.place} />;
  return <Session key={node.owner.id} id={node.owner.id} shown={shown} />;
}

export function Beside({ node, onClose }: { node: MapNode; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState<number | null>(null);
  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => setWidth(layout.width);
  return (
    <View style={styles.panel} onLayout={measure}>
      <View style={[styles.bar, { paddingTop: insets.top }]}>
        <Text style={styles.title} numberOfLines={1}>
          {nodeTitle(node)}
        </Text>
        <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close the panel">
          <Ionicons name="close" size={20} color={colors.textDim} />
        </Pressable>
      </View>
      {/* The bar has taken the top of the screen already. */}
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        <AreaWidth.Provider value={width}>
          <View style={styles.fill}>
            <Content node={node} />
          </View>
        </AreaWidth.Provider>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, backgroundColor: colors.background },
  fill: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', paddingStart: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, backgroundColor: colors.surface },
  title: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '600' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  note: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  page: { padding: spacing.lg, alignItems: 'flex-start' },
  address: { color: colors.text, fontSize: 17 },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  buttonText: { color: colors.accent, fontSize: 15 },
});
