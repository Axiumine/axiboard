// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The thing of a card opened without leaving the map: the page of its project, with all its tabs, on the session or the file;
// an agent's page, a page's address, and a session or a file of no project alone.
import { useQuery } from '@tanstack/react-query';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCanEditAgents } from '@/agents/queries';
import { AgentPage } from '@/components/agents/roster/AgentPage';
import { AgentReadOnly } from '@/components/agents/roster/AgentReadOnly';
import { FileView } from '@/components/files/FileView';
import { SessionColumn } from '@/components/session/SessionColumn';
import type { FileSource } from '@/files/file-source';
import { AreaWidth } from '@/layout/size';
import type { Project } from '@/projects/model';
import { copyText, isFile, isPage } from '@/session-map/open';
import { placeOfFile } from '@/session-map/place';
import { nodeTitle } from '@/session-map/words';
import { useScreenShown } from '@/layout/shown';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { MapNode } from '@axiboard/shared/session-map/types';
import { InProject } from './InProject';

function Note({ text }: { text: string }) {
  return <Text style={styles.note}>{text}</Text>;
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

type Props = { node: MapNode; projects: readonly Project[]; /** Under the map's head, which has the top of the screen. */ atSide: boolean; onClose: () => void };

/** What is in no project, under a bar with its name. */
function Alone({ node, onClose, children }: { node: MapNode; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <>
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
        <View style={styles.fill}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </>
  );
}

/** A file, once it is known which project has it. */
function File({ node, path, projects, onClose }: { node: MapNode; path: string; projects: readonly Project[]; onClose: () => void }) {
  const place = useQuery({ queryKey: ['session-map-file', path], queryFn: () => placeOfFile(path, projects) }).data;
  if (place && 'file' in place && place.project) return <InProject project={place.project} start={{ tab: 'files' }} file={place.file} onClose={onClose} />;
  let source: FileSource | null = null;
  if (place) source = 'listed' in place ? { kind: 'listed', filePath: place.listed } : { kind: 'project', root: place.file.root, path: place.file.path };
  return (
    <Alone node={node} onClose={onClose}>
      {source ? <FileView source={source} inline /> : <ActivityIndicator color={colors.accent} style={styles.note} />}
    </Alone>
  );
}

function Content({ node, projects, onClose }: Omit<Props, 'atSide'>) {
  const shown = useScreenShown();
  if (node.kind === 'thing' && isFile(node)) return <File node={node} path={node.thing.place} projects={projects} onClose={onClose} />;
  let alone: ReactNode = null;
  if (node.kind === 'question') alone = <Agent id={node.question.agent.id} />;
  else if (node.kind === 'thing' && isPage(node)) alone = <Page address={node.thing.place} />;
  const { id, project: of } = node.owner;
  const project = projects.find((one) => one.id === of.id);
  if (!alone && project) return <InProject project={project} start={{ tab: 'session', session: id }} onClose={onClose} />;
  return (
    <Alone node={node} onClose={onClose}>
      {alone ?? <Session id={id} shown={shown} />}
    </Alone>
  );
}

export function Beside({ node, projects, atSide, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState<number | null>(null);
  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => setWidth(layout.width);
  return (
    <View style={styles.panel} onLayout={measure}>
      <SafeAreaInsetsContext.Provider value={atSide ? { ...insets, top: 0 } : insets}>
        <AreaWidth.Provider value={width}>
          {/* Another card starts again from its own session or file. */}
          <Content key={node.id} node={node} projects={projects} onClose={onClose} />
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
