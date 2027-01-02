// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every fact of the chosen card, the cards it is linked with, and the ways to it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Found } from '@/session-map/index-nodes';
import { copyText, isPage } from '@/session-map/open';
import { hasWindow } from '@/session-map/place';
import { detailRows, nodeTitle } from '@/session-map/words';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import type { MapNode } from '@axiboard/shared/session-map/types';
import { originName } from '@axiboard/shared/session-map/words';

export type DetailsActions = {
  /** Beside the map on a wide screen, over it on a phone. */
  openHere: (id: string) => void;
  goTo: (id: string) => void;
  /** In a window of its own: null where there are no windows. */
  openWindow: ((id: string) => void) | null;
  menu: (id: string) => void;
  select: (id: string | null) => void;
};

type Props = { found: Found; isWide: boolean; actions: DetailsActions };

function IconButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.icon, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={18} color={colors.textDim} />
    </Pressable>
  );
}

function Button({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

function Link({ node, onPress }: { node: MapNode; onPress: (id: string) => void }) {
  const title = nodeTitle(node);
  return (
    <Pressable onPress={() => onPress(node.id)} style={styles.link} accessibilityRole="link" accessibilityLabel={title}>
      <Text style={styles.linkText} numberOfLines={2}>
        {title}
      </Text>
    </Pressable>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.value}>{children}</View>
    </View>
  );
}

/** What it came from, and what came from it. */
function Links({ found: { node, parent, root }, onSelect }: { found: Found; onSelect: (id: string) => void }) {
  const lost = !parent && root.isLost ? originName({ seen: { node: root.node, isVeiled: false, isDimmed: false, children: [] }, isLost: true }) : null;
  const from = node.kind === 'session' ? 'Started by' : node.kind === 'question' ? 'Asked by' : 'Made by';
  const groups = [
    { label: 'Started', nodes: node.children.filter(({ kind }) => kind === 'session') },
    { label: 'Asked', nodes: node.children.filter(({ kind }) => kind === 'question') },
    { label: 'Made', nodes: node.children.filter(({ kind }) => kind === 'thing') },
  ].filter(({ nodes }) => nodes.length);
  return (
    <>
      {parent ? (
        <Row label={from}>
          <Link node={parent} onPress={onSelect} />
        </Row>
      ) : null}
      {lost ? (
        <Row label={from}>
          <Text style={styles.text}>{lost}</Text>
        </Row>
      ) : null}
      {groups.map(({ label, nodes }) => (
        <Row key={label} label={label}>
          {nodes.map((child) => (
            <Link key={child.id} node={child} onPress={onSelect} />
          ))}
        </Row>
      ))}
    </>
  );
}

export function Details({ found, isWide, actions }: Props) {
  const { node } = found;
  const { id } = node;
  return (
    <View style={styles.fill}>
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header" numberOfLines={3}>
          {nodeTitle(node)}
        </Text>
        <IconButton icon="ellipsis-horizontal" label="Menu" onPress={() => actions.menu(id)} />
        <IconButton icon="close" label="Close the details" onPress={() => actions.select(null)} />
      </View>
      <View style={styles.buttons}>
        <Button label={isWide ? 'Beside the map' : 'Open here'} onPress={() => actions.openHere(id)} />
        {actions.openWindow && hasWindow(node) ? <Button label="New window" onPress={() => actions.openWindow!(id)} /> : null}
        <Button label="Go to it" onPress={() => actions.goTo(id)} />
        {node.kind === 'thing' && isPage(node) ? <Button label="Copy address" onPress={() => copyText(node.thing.place)} /> : null}
      </View>
      <ScrollView contentContainerStyle={styles.facts}>
        {detailRows(node).map(([label, value]) => (
          <Row key={label} label={label}>
            <Text style={styles.text} selectable>
              {value}
            </Text>
          </Row>
        ))}
        <Links found={found} onSelect={actions.select} />
        {node.kind === 'question' ? <Text style={styles.note}>A question to an agent opens no session: it gets one answer.</Text> : null}
      </ScrollView>
    </View>
  );
}

const SIDE = ON_COMPUTER ? 30 : 44;

const styles = StyleSheet.create({
  fill: { flexShrink: 1, minHeight: 0 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, paddingStart: spacing.lg, paddingEnd: spacing.sm, paddingTop: spacing.sm },
  title: { flex: 1, paddingTop: spacing.sm, color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  icon: { width: SIDE, height: SIDE, alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
  pressed: { opacity: 0.6 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  button: { flexGrow: 1, minHeight: ON_COMPUTER ? 32 : 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  buttonText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  facts: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.md },
  label: { width: 92, color: colors.textFaint, fontSize: 13 },
  value: { flex: 1, minWidth: 0 },
  text: { color: colors.text, fontSize: 13 },
  link: { minHeight: ON_COMPUTER ? 24 : 44, justifyContent: 'center' },
  linkText: { color: colors.accent, fontSize: 13 },
  note: { color: colors.textFaint, fontSize: 13 },
});
