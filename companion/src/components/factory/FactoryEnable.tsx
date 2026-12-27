// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Project } from '@/projects/model';
import { colors } from '@/theme';
import { INTRO_TEXT } from '@axiboard/shared/factory-consent-text';
import { Section } from '../project/Section';
import { FactoryButton } from './FactoryButton';
import { FactoryEnableConsent } from './FactoryEnableConsent';

/** The Factory tab until the user turns the factory on: what it does, and the button that asks for the consent. */
export function FactoryEnable({ project }: { project: Project }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Section title={INTRO_TEXT.title}>
        {INTRO_TEXT.paragraphs.map((paragraph) => (
          <Text key={paragraph} style={styles.text}>
            {paragraph}
          </Text>
        ))}
        <View style={styles.actions}>
          <FactoryButton label={INTRO_TEXT.enable} onPress={() => setAsking(true)} />
        </View>
      </Section>
      {asking ? <FactoryEnableConsent project={project} what="enable" onClose={() => setAsking(false)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  text: { color: colors.textDim, fontSize: 14, lineHeight: 20, marginBottom: 8 },
  actions: { flexDirection: 'row', marginTop: 4 },
});
