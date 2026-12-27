// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { ErrorText } from '@/components/form';
import { useFactoryRequest } from '@/factory/queries';
import { consentRows, revokeAction } from '@/factory/settings-consent-model';
import type { Project } from '@/projects/model';
import { spacing } from '@/theme';
import { TURN_OFF_TEXT, type ConsentWhat } from '@axiboard/shared/factory-consent-text';
import type { FactorySettings } from '@axiboard/shared/factory-types';
import { FactoryButton } from './FactoryButton';
import { FactoryEnableConsent } from './FactoryEnableConsent';

/**
 * The bottom of the settings: the consents that weaken a safeguard, to give (the project's name is typed) or to take back, and the
 * button that turns the factory off, which asks first. The engine's refusal is shown as it wrote it.
 */
export function FactorySettingsConsents({ project, settings }: { project: Project; settings: FactorySettings }) {
  const [asking, setAsking] = useState<ConsentWhat | null>(null);
  const { busy, error, run } = useFactoryRequest(project.id);
  const turnOff = () =>
    Alert.alert(TURN_OFF_TEXT.question, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: TURN_OFF_TEXT.button,
        style: 'destructive',
        onPress: () => {
          void run(revokeAction('enable'));
        },
      },
    ]);
  return (
    <View style={styles.box}>
      <View style={styles.buttons}>
        {consentRows(settings).map((row) => (
          <FactoryButton key={row.what} label={row.label} disabled={busy} onPress={() => (row.action === 'allow' ? setAsking(row.what) : void run(revokeAction(row.what)))} />
        ))}
        <FactoryButton label={TURN_OFF_TEXT.button} danger disabled={busy} onPress={turnOff} />
      </View>
      <ErrorText>{error}</ErrorText>
      {asking ? <FactoryEnableConsent project={project} what={asking} onClose={() => setAsking(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: spacing.xl },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
