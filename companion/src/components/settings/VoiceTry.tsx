// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { DictationStrip } from '@/components/composer/DictationStrip';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { Hint } from '@/components/form';
import { SettingRow } from '@/components/settings/found';
import { finishDictation, startDictation, useDictation } from '@/dictation/dictation';
import { useDictationReady } from '@/dictation/queries';
import { useShown } from '@/layout/shown';
import { VOICE_TRY } from '@/settings/rows';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';

/** Whose dictation it is: no session's, so that its text is in no field. */
const TRY = 'settings-try';

/** Voice › Try it: a dictation with the microphone of this device, whose text is shown here alone and goes with the page. */
export function VoiceTry() {
  const isKnown = useCapability('get-dictation');
  const isReady = useDictationReady();
  const isShown = useShown();
  const phase = useDictation((s) => s.phase);
  const isHere = useDictation((s) => s.sessionId === TRY);
  const [said, setSaid] = useState('');
  if (!isKnown) return null;

  const isListening = isHere && phase === 'listening';
  const start = () => {
    setSaid('');
    void startDictation(TRY, setSaid);
  };
  return (
    <SettingRow id={VOICE_TRY.id}>
      <Hint>{isReady ? VOICE_TRY.description : 'It needs an engine first: download one above, or use one that is on the computer’s disk.'}</Hint>
      {isReady ? (
        <View style={styles.row}>
          <FactoryButton
            label={isListening ? 'Done' : 'Start'}
            accessibilityLabel={isListening ? 'Finish the try' : 'Try the dictation'}
            disabled={phase !== 'idle' && !isListening}
            onPress={
              isListening
                ? () => {
                    void finishDictation();
                  }
                : start
            }
          />
        </View>
      ) : null}
      <DictationStrip sessionId={TRY} isShown={isShown} />
      {said ? (
        <Text style={styles.said} selectable accessibilityLiveRegion="polite">
          {said}
        </Text>
      ) : null}
    </SettingRow>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', marginTop: spacing.sm },
  said: { color: colors.text, fontSize: 15, lineHeight: 21, marginTop: spacing.sm },
});
