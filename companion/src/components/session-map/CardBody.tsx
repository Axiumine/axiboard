// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is written on a card of the session map, on the map (fixed heights) and in the tree.
import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { MAP_STATE_COLORS } from '@/session-map/palette';
import { MAP_WORDS } from '@/session-map/words';
import { colors } from '@/theme';
import { ROW_STATE_WORDS } from '@axiboard/shared/session-state-word';
import type { SeenNode } from '@axiboard/shared/session-map/filters';
import type { MapNode, MapQuestion, MapSession, MapThing } from '@axiboard/shared/session-map/types';
import { VEILED, figures, questionFacts, thingFacts } from '@axiboard/shared/session-map/words';

/** On the map a card has its size: the phone's text setting does not make the words larger than it. */
const text = (fixed: boolean) => (fixed ? { maxFontSizeMultiplier: 1 } : {});

type IconName = keyof typeof Ionicons.glyphMap;
const ICONS: Readonly<Record<MapThing['kind'], IconName>> = { file: 'code-slash-outline', document: 'document-text-outline', page: 'globe-outline', more: 'ellipsis-horizontal' };

function SessionBody({ session, fixed }: { session: MapSession; fixed: boolean }) {
  const { state, project, title, agent, track, squad, cli, memory } = session;
  const color = MAP_STATE_COLORS[state];
  return (
    <>
      <View style={styles.line}>
        <View style={[styles.dot, { backgroundColor: color }]} />
        <Text {...text(fixed)} style={[styles.state, { color }]}>
          {ROW_STATE_WORDS[state]}
        </Text>
        <Text {...text(fixed)} style={[styles.small, styles.end]} numberOfLines={1}>
          {project.name}
        </Text>
      </View>
      <Text {...text(fixed)} style={styles.title} numberOfLines={2}>
        {title}
      </Text>
      <View style={styles.line}>
        <Ionicons name="person-circle-outline" size={12} color={agent ? colors.accent : colors.textFaint} />
        <Text {...text(fixed)} style={[styles.small, agent && styles.agent]} numberOfLines={1}>
          {[agent?.name ?? 'No agent', track, squad].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={styles.line}>
        <Text {...text(fixed)} style={styles.small} numberOfLines={1}>
          {[MAP_WORDS.cli(cli), ...figures(session, MAP_WORDS)].join(' · ')}
        </Text>
        {memory === null ? null : (
          <Text {...text(fixed)} style={[styles.small, styles.end]}>
            {MAP_WORDS.bytes(memory)}
          </Text>
        )}
      </View>
    </>
  );
}

function QuestionBody({ question, fixed }: { question: MapQuestion; fixed: boolean }) {
  const [outcome, ago, cli] = questionFacts(question, MAP_WORDS);
  return (
    <>
      <View style={styles.line}>
        <Ionicons name="chatbubble-ellipses-outline" size={12} color={colors.accent} />
        <Text {...text(fixed)} style={[styles.small, styles.agent]} numberOfLines={1}>
          {question.agent.name}
        </Text>
        <Text {...text(fixed)} style={[styles.small, styles.end]}>
          {outcome}
        </Text>
      </View>
      <Text {...text(fixed)} style={styles.title} numberOfLines={2}>
        {`“${question.text}”`}
      </Text>
      <Text {...text(fixed)} style={styles.small} numberOfLines={1}>
        {[cli, ago].join(' · ')}
      </Text>
    </>
  );
}

function ThingBody({ thing, fixed }: { thing: MapThing; fixed: boolean }) {
  return (
    <>
      <View style={styles.line}>
        <Ionicons name={ICONS[thing.kind]} size={14} color={colors.textDim} />
        <Text {...text(fixed)} style={[styles.title, styles.name]} numberOfLines={1}>
          {thing.name}
        </Text>
      </View>
      <Text {...text(fixed)} style={styles.small} numberOfLines={1}>
        {[thing.place, ...thingFacts(thing, MAP_WORDS)].filter(Boolean).join(' · ')}
      </Text>
    </>
  );
}

function Body({ node, fixed }: { node: MapNode; fixed: boolean }) {
  if (node.kind === 'session') return <SessionBody session={node.owner} fixed={fixed} />;
  if (node.kind === 'question') return <QuestionBody question={node.question} fixed={fixed} />;
  return <ThingBody thing={node.thing} fixed={fixed} />;
}

export function CardBody({ seen, fixed = false }: { seen: SeenNode; fixed?: boolean }) {
  if (!seen.isVeiled) return <Body node={seen.node} fixed={fixed} />;
  return (
    <Text {...text(fixed)} style={styles.small}>
      {VEILED}
    </Text>
  );
}

/** The frame of a card: its kind and state, whether the filters dim it, whether it is the chosen one. */
export function cardFrame({ node, isVeiled, isDimmed }: SeenNode, isChosen: boolean) {
  const attention = node.kind === 'session' && node.owner.state === 'attention';
  return [
    styles.card,
    node.kind === 'question' && styles.question,
    node.kind === 'thing' && styles.thing,
    node.kind === 'session' && node.owner.state !== 'stopped' && { borderColor: MAP_STATE_COLORS[node.owner.state] },
    attention && styles.attention,
    isVeiled && styles.veiled,
    isDimmed && styles.dimmed,
    isChosen && styles.chosen,
  ];
}

const styles = StyleSheet.create({
  card: { justifyContent: 'space-between', paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.raised, overflow: 'hidden' },
  question: { borderStyle: 'dashed', borderColor: '#42798f' },
  thing: { backgroundColor: colors.surface },
  attention: { backgroundColor: 'rgba(240,160,80,0.12)' },
  veiled: { justifyContent: 'center', borderStyle: 'dashed', borderColor: colors.textFaint, backgroundColor: 'transparent' },
  dimmed: { borderStyle: 'dashed' },
  chosen: { borderColor: colors.accent, borderWidth: 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  state: { fontSize: 11.5, fontWeight: '600' },
  small: { flexShrink: 1, color: colors.textFaint, fontSize: 11.5 },
  end: { marginStart: 'auto' },
  agent: { color: colors.accent },
  title: { color: colors.text, fontSize: 13.5, lineHeight: 17, fontWeight: '600' },
  name: { flexShrink: 1, fontSize: 13 },
});
