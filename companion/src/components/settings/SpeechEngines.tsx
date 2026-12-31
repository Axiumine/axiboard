// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';

import type { SpeechEngineDto } from '@axiboard/shared/remote/dto-speech';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Hint } from '@/components/form';
import { askEngine, isComing, sizeText, stateText, stoppedText, useSpeechEngines, type EngineMethod } from '@/settings/speech';
import { colors, spacing } from '@/theme';

const open = (url: string) => {
  Linking.openURL(url).catch(() => {
    /* the name of the licence is there */
  });
};

/** Said before the computer does it: how much it takes, under which licence, and that it goes on alone. */
function askToDownload({ name, totalBytes, bytes, license }: SpeechEngineDto, download: () => void): void {
  Alert.alert(`Download ${name}?`, `${sizeText(totalBytes - bytes)} on the computer’s disk. It goes on there even if you leave.\n\n${license.credit}. Licence: ${license.name}.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Download', onPress: download },
  ]);
}

/** Said before one goes. `isLast`: Always listening is on, and no other engine is there for it. */
function askToDelete({ name, state, bytes }: SpeechEngineDto, isLast: boolean, remove: () => void): void {
  const lost = state === 'partial' ? `The ${sizeText(bytes)} that came are lost, and a download starts from the beginning.` : 'It can be downloaded again.';
  const off = isLast ? '\n\nAlways listening turns off, and is turned on again only at the computer.' : '';
  Alert.alert(`Delete ${name} from the computer?`, `${lost}${off}`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: remove },
  ]);
}

/** `isLast`: Always listening is on, and hears with this one alone. */
interface EngineProps {
  engine: SpeechEngineDto;
  isLast: boolean;
}

/** What can be done with an engine now. */
function Actions({ engine, isLast, ask }: EngineProps & { ask: (method: EngineMethod) => void }) {
  const { name, state, isUsed, sharedBy } = engine;
  const download = () => askToDownload(engine, () => ask('download-speech-engine'));
  const remove = () => askToDelete(engine, isLast, () => ask('delete-speech-engine'));
  if (isComing(engine))
    return (
      <View style={styles.actions}>
        <FactoryButton label="Cancel" accessibilityLabel={`Cancel the download of ${name}`} onPress={() => ask('cancel-speech-download')} />
      </View>
    );
  const use = <FactoryButton label="Use" accessibilityLabel={`Use ${name}`} onPress={() => ask('use-speech-engine')} />;
  // Whatever is missing comes first, and that app is the one to delete it.
  if (sharedBy) return isUsed && state === 'ready' ? null : <View style={styles.actions}>{use}</View>;
  return (
    <View style={styles.actions}>
      {state === 'ready' ? null : <FactoryButton label={state === 'partial' ? 'Resume' : 'Download'} accessibilityLabel={`${state === 'partial' ? 'Resume the download of' : 'Download'} ${name}`} onPress={download} />}
      {state === 'ready' && !isUsed ? use : null}
      {state === 'missing' ? null : <FactoryButton danger label="Delete" accessibilityLabel={`Delete ${name}`} onPress={remove} />}
    </View>
  );
}

function Engine({ engine, isLast }: EngineProps) {
  const { name, state, bytes, totalBytes, license, isBest, isSuggested, isUsed, sharedBy, note } = engine;
  const [refused, setRefused] = useState<string | null>(null);
  const ask = (method: EngineMethod) => {
    setRefused(null);
    void askEngine(method, engine.id).then(setRefused);
  };
  return (
    <View style={styles.engine}>
      <View style={styles.names}>
        <Text style={styles.name}>{name}</Text>
        {isUsed && state === 'ready' ? <Text style={[styles.mark, styles.used]}>In use</Text> : null}
        {isSuggested ? <Text style={styles.mark}>Suggested</Text> : null}
        {isBest ? <Text style={styles.mark}>Best for this computer</Text> : null}
      </View>
      <Hint>{stateText(engine)}</Hint>
      {state === 'downloading' && !sharedBy ? (
        <View style={styles.track} accessibilityRole="progressbar" accessibilityLabel={`Download of ${name}`} accessibilityValue={{ min: 0, max: 100, now: Math.floor((bytes / totalBytes) * 100) }}>
          <View style={[styles.done, { width: `${(bytes / totalBytes) * 100}%` }]} />
        </View>
      ) : null}
      {note && !sharedBy ? <Hint>{note}</Hint> : null}
      <Hint>
        {`${license.credit}. Licence: `}
        <Text style={styles.link} accessibilityRole="link" onPress={() => open(license.url)}>
          {license.name}
        </Text>
        {'. '}
        <Text style={styles.link} accessibilityRole="link" onPress={() => open(license.page)}>
          About the model
        </Text>
      </Hint>
      <ErrorText>{stoppedText(engine) ?? refused}</ErrorText>
      <Actions engine={engine} isLast={isLast} ask={ask} />
    </View>
  );
}

/** Voice › Engine: the speech engines of the computer, downloaded, chosen and deleted from here. `isListening`: Always listening is on there. */
export function SpeechEngines({ isListening }: { isListening: boolean }) {
  const { data, error } = useSpeechEngines();
  if (!data) return error ? <ErrorText>{error.message}</ErrorText> : <ActivityIndicator color={colors.accent} style={styles.wait} />;
  const ready = data.engines.filter(({ state }) => state === 'ready');
  const isLast = ({ isUsed, state }: SpeechEngineDto) => isListening && isUsed && state === 'ready' && ready.length === 1;
  return (
    <View style={styles.engines}>
      <ErrorText>{data.unavailable}</ErrorText>
      {data.engines.map((engine) => (
        <Engine key={engine.id} engine={engine} isLast={isLast(engine)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  engines: { gap: spacing.md, marginTop: spacing.sm },
  engine: { gap: spacing.xs, padding: spacing.md, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  names: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  name: { color: colors.text, fontSize: 15, fontWeight: '600' },
  mark: { color: colors.textDim, fontSize: 12, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2, backgroundColor: colors.raised },
  used: { color: colors.running },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.raised },
  done: { height: 4, backgroundColor: colors.accent },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  link: { color: colors.accent },
  wait: { alignSelf: 'flex-start', marginTop: spacing.sm },
});
