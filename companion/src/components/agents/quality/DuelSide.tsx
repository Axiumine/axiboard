// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One of the two tries: its files, what to look at, its cost and diff, with Keep this one.
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { DiffLines } from '@/components/git/DiffLines';
import { diffLines } from '@axiboard/shared/git-tree';
import { duelSummary } from '@axiboard/shared/agents-quality-words';
import type { AgentDuelSide } from '@axiboard/shared/remote/dto-agents-review';
import { Card, styles } from './parts';

/** Lines of a diff drawn at a time: a long one would stall the screen. */
const PAGE = 300;

function Diff({ diff }: { diff: string }) {
  const [shown, setShown] = useState(0);
  if (!diff) return <Text style={styles.note}>No change yet.</Text>;
  if (!shown) return <FactoryButton label="Show the diff" onPress={() => setShown(PAGE)} />;
  const lines = diffLines(diff);
  return (
    <>
      <ScrollView horizontal>
        <View>
          <DiffLines lines={lines.slice(0, shown)} style={local.line} />
        </View>
      </ScrollView>
      <View style={styles.actions}>
        {lines.length > shown ? <FactoryButton label="Show more" onPress={() => setShown(shown + PAGE)} /> : null}
        <FactoryButton label="Hide the diff" onPress={() => setShown(0)} />
      </View>
    </>
  );
}

type Props = { side: AgentDuelSide; kept: number | null; disabled: boolean; onKeep: () => void };

export function DuelSide({ side, kept, disabled, onKeep }: Props) {
  return (
    <Card>
      <Text style={styles.title} accessibilityRole="header">
        {side.profileName} ({side.cli}){side.running ? ' · running' : ''}
      </Text>
      <Text style={styles.mono}>{side.branch}</Text>
      <Text style={styles.note}>{side.worktreePath}</Text>
      <Text style={styles.text}>{duelSummary(side)}</Text>
      {side.risks.map((risk) => (
        <Text key={risk} style={styles.warn}>
          {risk}
        </Text>
      ))}
      {side.files.map((file) => (
        <Text key={file.path} style={styles.mono}>
          {file.path} +{file.added} −{file.removed}
        </Text>
      ))}
      <Diff diff={side.diff} />
      <FactoryButton label={kept === side.slot ? 'Kept' : 'Keep this one'} accessibilityLabel={`${kept === side.slot ? 'Kept' : 'Keep this one'}: ${side.profileName}`} disabled={disabled || kept !== null} onPress={onKeep} />
    </Card>
  );
}

const local = StyleSheet.create({ line: { fontFamily: 'Menlo', fontSize: 11.5, lineHeight: 16 } });
