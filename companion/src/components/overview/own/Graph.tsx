// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { GraphLines } from '@/components/git/GraphLines';
import { Sheet } from '@/components/Sheet';
import { graphRows, type GraphRow } from '@/git/graph';
import { useLaneColours } from '@/git/lane-colours';
import { useCardScale } from '@/overview/fit';
import { colors, spacing } from '@/theme';
import { rowsThatFit } from '@axiboard/shared/overview/fit';
import type { CommitRef, GraphCommit, GraphSource } from '@axiboard/shared/overview/sources-git';
import { softSource } from '@axiboard/shared/overview/view-state';
import { agoText } from '@axiboard/shared/overview/when';
import { graphsOf } from '@axiboard/shared/overview/widgets/git';
import { commitTitle, refsShown } from '@axiboard/shared/overview/widgets/git-graph';
import { ActionArea, type RunAction } from '../bodies/parts';
import { CardText } from '../CardText';
import type { OwnProps } from './index';

// The latest commits of a repository with the lines of their graph, as the History draws them: as many as fit, each of them
// opens there. With several repositories, one at a time.

/** The repository each project was left on, as long as this window is open. */
const chosen = new Map<string, string>();

const PILLS: Readonly<Record<CommitRef['kind'], { backgroundColor: string; color: string }>> = {
  head: { backgroundColor: 'rgba(128,136,255,0.45)', color: colors.text },
  branch: { backgroundColor: 'rgba(128,136,255,0.3)', color: colors.text },
  remote: { backgroundColor: 'rgba(255,255,255,0.1)', color: colors.textDim },
  tag: { backgroundColor: 'rgba(224,160,80,0.3)', color: colors.text },
};

function Refs({ refs, most }: { refs: readonly CommitRef[]; most: number }) {
  const { shown, more } = refsShown(refs, most);
  if (!shown.length) return null;
  return (
    <View style={styles.refs}>
      {shown.map(({ kind, name }) => (
        <CardText key={`${kind} ${name}`} style={[styles.pill, PILLS[kind]]} numberOfLines={1}>
          {name}
        </CardText>
      ))}
      {more > 0 ? <CardText style={styles.meta}>+{more}</CardText> : null}
    </View>
  );
}

type CommitProps = {
  commit: GraphCommit;
  row: GraphRow | undefined;
  lanes: number;
  colours: string[];
  repoPath: string;
  /** Its repository, where nothing else in the card says which one it is. */
  folder: string | undefined;
  width: number;
  now: number;
  onAction: RunAction;
};

function Commit({ commit, row, lanes, colours, repoPath, folder, width, now, onAction }: CommitProps) {
  const { fit, detailFrom } = useCardScale();
  const { hash, subject, author, at, refs } = commit;
  const isWide = width >= detailFrom;
  return (
    <ActionArea action={{ op: 'open-commit', vcs: 'git', repoPath, hash }} label={commitTitle(commit, now)} style={[styles.row, { height: fit.heights.row }]} onAction={onAction}>
      {row ? (
        <View style={styles.lanes}>
          <GraphLines row={row} lanes={lanes} palette={colours} isHead={refs.some(({ kind }) => kind === 'head')} height={fit.heights.row} />
        </View>
      ) : null}
      <Refs refs={refs} most={fit.isNarrow(width) ? 1 : 2} />
      <CardText style={styles.text} numberOfLines={1}>
        {subject || hash.slice(0, 7)}
      </CardText>
      {isWide ? (
        <CardText style={styles.author} numberOfLines={1}>
          {author}
        </CardText>
      ) : null}
      <CardText style={styles.meta} numberOfLines={1}>
        {[folder, agoText(at, now)].filter(Boolean).join(' · ')}
      </CardText>
    </ActionArea>
  );
}

type PickerProps = { graphs: GraphSource['parts']; shown: string; onPick: (repoPath: string) => void };

function Picker({ graphs, shown, onPick }: PickerProps) {
  const { fit } = useCardScale();
  const [isOpen, setIsOpen] = useState(false);
  const name = graphs.find(({ repoPath }) => repoPath === shown)?.name ?? '';
  return (
    <>
      <Pressable onPress={() => setIsOpen(true)} style={({ pressed }) => [styles.picker, { height: fit.heights.more }, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Repository: ${name}`} accessibilityHint="Chooses another one">
        <CardText style={styles.name} numberOfLines={1}>
          {name}
        </CardText>
        <Ionicons name="chevron-down" size={16} color={colors.textDim} />
      </Pressable>
      <Sheet visible={isOpen} title="Repository" options={graphs.map(({ repoPath, name: label }) => ({ label, ...(repoPath === shown && { hint: 'shown now' }), onPress: () => onPick(repoPath) }))} onClose={() => setIsOpen(false)} />
    </>
  );
}

export function Graph({ project, sources, now, room, width, onAction }: OwnProps) {
  const { fit } = useCardScale();
  const [repoPath, setRepoPath] = useState(() => chosen.get(project.id));
  const colours = useLaneColours();
  const source = softSource({ sources, now }, 'graph');
  const graphs = source ? graphsOf(source) : [];
  const graph = graphs.find((one) => one.repoPath === repoPath) ?? graphs[0];
  if (!graph) return null;
  const { row, more } = fit.heights;
  const hasPicker = graphs.length > 1 && room >= more + row;
  const commits = graph.items.slice(
    0,
    rowsThatFit(
      room - (hasPicker ? more : 0),
      graph.items.map(() => row),
    ),
  );
  const folder = graphs.length > 1 && !hasPicker ? graph.name : undefined;
  const { rows, lanes } = graphRows(commits);
  const pick = (path: string) => {
    chosen.set(project.id, path);
    setRepoPath(path);
  };
  return (
    <>
      {hasPicker ? <Picker graphs={graphs} shown={graph.repoPath} onPick={pick} /> : null}
      {commits.map((commit, index) => (
        <Commit key={commit.hash} commit={commit} row={rows[index]} lanes={lanes} colours={colours} repoPath={graph.repoPath} folder={folder} width={width} now={now} onAction={onAction} />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  picker: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: 6 },
  pressed: { backgroundColor: 'rgba(255,255,255,0.05)' },
  name: { flexShrink: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: 6 },
  lanes: { flexShrink: 0, maxWidth: '30%', overflow: 'hidden' },
  refs: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 1, maxWidth: '40%' },
  pill: { flexShrink: 1, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, overflow: 'hidden', fontSize: 12 },
  text: { flex: 1, color: colors.text, fontSize: 15 },
  author: { flexShrink: 1, maxWidth: '20%', color: colors.textDim, fontSize: 13 },
  meta: { flexShrink: 0, color: colors.textDim, fontSize: 13, fontVariant: ['tabular-nums'] },
});
