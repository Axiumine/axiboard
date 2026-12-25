// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, type Href } from 'expo-router';
import { StyleSheet, Text } from 'react-native';

import { Section } from '@/components/project/Section';
import { colors } from '@/theme';
import { useVoice } from '@/voice/queries';
import { voiceText } from '@/voice/words';

/** On top of Settings › Voice: what the voice is at now, and the way to its board. */
export function VoiceNow() {
  const voice = useVoice();
  if (!voice) return null;
  return (
    <Section title="Now" action="Show the board" onAction={() => router.push('/voice' as Href)}>
      <Text style={styles.now}>{voiceText(voice)}</Text>
    </Section>
  );
}

const styles = StyleSheet.create({ now: { color: colors.text, fontSize: 15 } });
