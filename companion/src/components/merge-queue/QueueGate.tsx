// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, MONO } from '@/components/form';
import { Section } from '@/components/project/Section';
import { useQueueSetup, useQueueSwitchSupported } from '@/merge-queue/setup';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { QUEUE_INTRO } from '@axiboard/shared/merge-queue-text';
import type { MergeQueueStateDto } from '@axiboard/shared/remote/dto-merge-queue';
import { QueueSetupForm } from './QueueSetupForm';

const OLD_COMPUTER = 'It is off. To turn it on from here, update Axiboard on the computer; or turn it on there, in the Queue tab of the project.';
const MISSING = 'The queue needs a program that is not installed on the computer (git-mq). Install it there from Installers: open the Commands palette of a session, choose the Installers tab and run git-mq. Or run this in a terminal of the computer:';

type OnTurnedOn = (warnings: readonly string[]) => void;

/** What turning it on meets on the computer, read when the screen shows and on "Check again". */
function Setup({ project, onTurnedOn }: { project: Project; onTurnedOn: OnTurnedOn }) {
  const { data, error, isFetching, refetch } = useQueueSetup(project.id);
  const again = (label: string) => (
    <View style={styles.actions}>
      <FactoryButton
        label={label}
        disabled={isFetching}
        onPress={() => {
          void refetch();
        }}
      />
    </View>
  );
  if (error)
    return (
      <>
        <ErrorText>{error.message}</ErrorText>
        {again('Try again')}
      </>
    );
  if (!data)
    return (
      <View style={styles.wait}>
        <ActivityIndicator color={colors.accent} />
        <Text style={styles.text}>{"Looking at the project's repositories..."}</Text>
      </View>
    );
  if (!data.installed)
    return (
      <>
        <Text style={styles.text}>{MISSING}</Text>
        <Text style={styles.code} selectable>
          {data.installCommand}
        </Text>
        {again('Check again')}
      </>
    );
  return <QueueSetupForm project={project} setup={data} onTurnedOn={onTurnedOn} />;
}

/** The Queue tab of a project whose queue is off, as on the desktop: what it does, and turning it on. */
export function QueueGate({ project, state, onTurnedOn }: { project: Project; state: MergeQueueStateDto; onTurnedOn: OnTurnedOn }) {
  const canSwitch = useQueueSwitchSupported();
  const stopped = state.unsupported ?? (canSwitch ? null : OLD_COMPUTER);
  return (
    <Section title="Merge queue">
      <Text style={styles.text}>{QUEUE_INTRO}</Text>
      {stopped === null ? <Setup project={project} onTurnedOn={onTurnedOn} /> : <Text style={[styles.text, styles.stopped]}>{stopped}</Text>}
    </Section>
  );
}

const styles = StyleSheet.create({
  text: { color: colors.textDim, fontSize: 14, lineHeight: 20 },
  stopped: { color: colors.text, marginTop: spacing.sm },
  wait: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  code: { fontFamily: MONO, fontSize: 12.5, lineHeight: 18, color: colors.text, backgroundColor: colors.raised, borderRadius: 8, padding: spacing.md, marginTop: spacing.sm },
  actions: { flexDirection: 'row', marginTop: spacing.sm },
});
