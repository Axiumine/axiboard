// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of a pull request (GitLab: merge request) with its target branch, a file at a time: the lines of the two
// branches one under the other, and, when they are resolved by hand, the choices under each. The merge is committed and
// pushed to the request's branch once every conflict has a choice, after a yes.
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErrorText, formStyles, Hint, PrimaryButton } from '@/components/form';
import { queryClient } from '@/remote/query';
import { choose, pushResolution, startAgain, useConflicts, useResolution, type ConflictsOf, type Resolution } from '@/pulls/conflicts';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { choicesOf, pushQuestion, standingText } from '@axiboard/shared/pull-conflicts';
import type { Conflicts } from '@axiboard/shared/remote/dto-conflicts';
import { ConflictFileView } from './ConflictFileView';

export function ConflictsView({ of, isByHand }: { of: ConflictsOf; isByHand: boolean }) {
  const { data, isFetching, refetch } = useConflicts(of);
  const found = data && 'files' in data ? data : null;
  const again = () => {
    if (found) startAgain(of, found);
    refetch().catch(() => {});
  };
  // What is on the screen stays while it is read again, but for a resolution: its choices are about those commits.
  if (!data || (isFetching && !found)) {
    return (
      <View style={formStyles.center}>
        <ActivityIndicator color={colors.accent} />
        <Text style={formStyles.empty}>Fetching the two branches and merging them…</Text>
      </View>
    );
  }
  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
      {found ? <Found of={of} found={found} isByHand={isByHand} /> : <ErrorText>{data.error || 'The conflicts could not be read.'}</ErrorText>}
      <Pressable onPress={again} disabled={isFetching} accessibilityRole="button">
        <Text style={formStyles.link}>{isFetching ? 'Reading…' : 'Read again'}</Text>
      </Pressable>
    </ScrollView>
  );
}

function Found({ of, found, isByHand }: { of: ConflictsOf; found: Conflicts; isByHand: boolean }) {
  const [at, setAt] = useState(0);
  const resolution = useResolution(of, found);
  const { files, more } = found;
  const index = Math.min(at, files.length - 1);
  const file = files[index];
  if (!file) return <Text style={styles.note}>{`Git merges this branch into ${of.base} with no conflict.`}</Text>;
  const step = (by: number) => setAt((files.length + index + by) % files.length);
  return (
    <>
      <ConflictFileView
        file={file}
        base={of.base}
        place={files.length > 1 ? `${index + 1} of ${files.length}` : ''}
        onPrevious={files.length > 1 ? () => step(-1) : undefined}
        onNext={files.length > 1 ? () => step(1) : undefined}
        hand={isByHand ? { drafts: resolution.drafts, choose: (key, choice) => choose(of, found, key, choice) } : null}
      />
      {more ? <Text style={styles.note}>{`Conflicting files not shown: ${more}.`}</Text> : null}
      {isByHand ? <Commit of={of} found={found} resolution={resolution} /> : null}
    </>
  );
}

/** The end of a resolution: commit the merge and push it, asked before it is done, and what came of it. */
function Commit({ of, found, resolution }: { of: ConflictsOf; found: Conflicts; resolution: Resolution }) {
  const online = useConnection((s) => s.status.state === 'online');
  const standing = standingText(found, resolution);
  if (standing !== null) return <Text style={styles.note}>{standing}</Text>;
  const chosen = choicesOf(found.files, resolution.drafts);
  const missing = found.files.filter((file) => !choicesOf([file], resolution.drafts)).length;
  const push = async () => {
    await pushResolution(of, found, chosen ?? []);
    // The page of the request, which may show its new commit by now.
    await queryClient.invalidateQueries({ predicate: ({ queryKey: [name] }) => name === 'gitlab' || (typeof name === 'string' && name.startsWith('pull-request')) });
  };
  const confirm = () =>
    Alert.alert('Commit and push', pushQuestion(of.base, of.branch), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Commit and push',
        onPress: () => {
          push().catch(() => {});
        },
      },
    ]);
  return (
    <>
      {resolution.sent && 'error' in resolution.sent ? <ErrorText>{resolution.sent.error}</ErrorText> : null}
      {chosen ? null : <Hint>{`Choose for every conflict first. ${missing === 1 ? 'One file has' : `${missing} files have`} something left to choose.`}</Hint>}
      <PrimaryButton label="Commit and push…" disabled={!chosen || !online} onPress={confirm} />
    </>
  );
}

const styles = StyleSheet.create({
  note: { color: colors.textDim, fontSize: 13, lineHeight: 18, marginTop: spacing.sm },
});
