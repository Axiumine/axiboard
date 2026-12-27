// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Label, MONO, PrimaryButton, SelectRow } from '@/components/form';
import { useQueueRequest } from '@/merge-queue/queries';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { NO_BRANCH, NO_REPOSITORY, canTurnOn, gateText, landingChoices, sharedText, turnOnEffects } from '@axiboard/shared/merge-queue-text';
import type { MergeQueueRepositoryDto, MergeQueueRequestDto, MergeQueueSetupDto, QueueLanding } from '@axiboard/shared/remote/dto-merge-queue';

const folderName = (root: string): string => root.split(/[\\/]/).filter(Boolean).at(-1) ?? root;

/** The repository of the queue: named when the project has one, chosen when it has more. */
function RepositoryChoice({ repositories, chosen, onChoose }: { repositories: readonly MergeQueueRepositoryDto[]; chosen: string; onChoose: (root: string) => void }) {
  if (repositories.length < 2)
    return (
      <Text style={styles.text}>
        Repository: <Text style={styles.mono}>{chosen}</Text>
      </Text>
    );
  return (
    <>
      <Label>Repository</Label>
      <SelectRow title="Repository" choices={repositories.map(({ root }) => ({ key: root, label: folderName(root) }))} selected={chosen} onSelect={onChoose} />
    </>
  );
}

function LandingRow({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.landing} accessibilityRole="radio" accessibilityState={{ checked: on }}>
      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? colors.accent : colors.textFaint} />
      <Text style={styles.landingText}>{label}</Text>
    </Pressable>
  );
}

/** What checks the batches, and what the other projects of the repository, or the user, must know of it first. */
function Facts({ repository, landing }: { repository: MergeQueueRepositoryDto; landing: QueueLanding }) {
  const gate = gateText(repository, 'the computer');
  const shared = sharedText(repository, landing);
  return (
    <>
      <Text style={[styles.text, gate.code === null && styles.stop]}>{gate.text}</Text>
      {gate.code === null ? null : (
        <Text style={styles.code} selectable>
          {gate.code}
        </Text>
      )}
      {shared === null ? null : <Text style={styles.warn}>{shared}</Text>}
      {repository.branch === null ? <Text style={[styles.text, styles.stop]}>{NO_BRANCH}</Text> : null}
    </>
  );
}

/**
 * The choices of a queue about to be turned on, as on the desktop: the repository, how its commits land, and what it does to the
 * repository. `onTurnedOn` hears the warnings of the computer.
 */
export function QueueSetupForm({ project, setup, onTurnedOn }: { project: Project; setup: MergeQueueSetupDto; onTurnedOn: (warnings: readonly string[]) => void }) {
  const [root, setRoot] = useState('');
  const [picked, setPicked] = useState<QueueLanding | null>(null);
  const { busy, error, run } = useQueueRequest(project.id);
  const repository = setup.repositories.find((one) => one.root === root) ?? setup.repositories.at(0);
  if (!repository) return <Text style={styles.text}>{NO_REPOSITORY}</Text>;
  // What was chosen, else what a project that has the queue on already chose, else by itself.
  const landing = picked ?? repository.shared?.landing ?? 'direct';
  const turnOn = async () => {
    const request: MergeQueueRequestDto = { repository: repository.root, landing };
    const answer = await run<{ warnings: string[] }>('activate-merge-queue', [request]);
    if (answer) onTurnedOn(answer.warnings);
  };
  return (
    <>
      <RepositoryChoice repositories={setup.repositories} chosen={repository.root} onChoose={setRoot} />
      <Facts repository={repository} landing={landing} />
      <Label>How commits land</Label>
      <View accessibilityRole="radiogroup">
        {landingChoices(repository, setup.integrationBranch).map((choice) => (
          <LandingRow key={choice.landing} label={choice.label} on={choice.landing === landing} onPress={() => setPicked(choice.landing)} />
        ))}
      </View>
      <Label>Before you turn it on</Label>
      {turnOnEffects(repository, landing, setup.integrationBranch).map((line) => (
        <Text key={line} style={styles.point}>{`•  ${line}`}</Text>
      ))}
      <ErrorText>{error}</ErrorText>
      <PrimaryButton
        label="Turn on the merge queue"
        busyLabel="Turning it on..."
        busy={busy}
        disabled={!canTurnOn(repository)}
        onPress={() => {
          void turnOn();
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  text: { color: colors.textDim, fontSize: 14, lineHeight: 20, marginTop: spacing.sm },
  stop: { color: colors.danger },
  mono: { fontFamily: MONO, fontSize: 12.5, color: colors.text },
  code: { fontFamily: MONO, fontSize: 12.5, lineHeight: 18, color: colors.text, backgroundColor: colors.raised, borderRadius: 8, padding: spacing.md, marginTop: spacing.sm },
  warn: { color: colors.attention, fontSize: 13, lineHeight: 19, marginTop: spacing.sm },
  landing: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, paddingVertical: spacing.xs },
  landingText: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20 },
  point: { color: colors.textDim, fontSize: 13, lineHeight: 19, marginTop: spacing.xs },
});
