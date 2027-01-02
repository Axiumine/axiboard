// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a merge request is merged, asked before it is: squashing its commits, taking its source branch away. What the
// merge request asks for is ticked at first, as on the desktop.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { PrimaryButton, SwitchRow } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { MR_ACTION_COPY, type MergeOptions, type MergeRequestHead } from '@/gitlab/model';
import { colors, spacing } from '@/theme';

type Props = { head: MergeRequestHead; action: 'merge' | 'merge-auto'; onMerge: (options: MergeOptions) => void; onClose: () => void };

export function MergeSheet({ head, action, onMerge, onClose }: Props) {
  const [squash, setSquash] = useState(head.squash);
  const [removeSourceBranch, setRemove] = useState(head.removeSourceBranch);
  const copy = MR_ACTION_COPY[action];
  return (
    <Sheet visible title={copy.title} onClose={onClose}>
      <View style={styles.body}>
        <Text style={styles.text}>{`!${head.iid} ${head.title}\n${head.sourceBranch} → ${head.targetBranch}\n\n${copy.text}`}</Text>
        <SwitchRow label="Squash commits" value={squash} onChange={setSquash} />
        <SwitchRow label="Delete the source branch" value={removeSourceBranch} onChange={setRemove} />
        <PrimaryButton
          label={copy.confirm}
          onPress={() => {
            onClose();
            onMerge({ squash, removeSourceBranch });
          }}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.sm },
  text: { color: colors.text, fontSize: 14, lineHeight: 20 },
});
