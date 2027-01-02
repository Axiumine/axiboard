// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import type { LocalModelDto, LocalModelsDto } from '@axiboard/shared/remote/dto-local-model';
import { modelSize, sizeText } from '@axiboard/shared/voice-setting-words';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Hint } from '@/components/form';
import { bringModel, tryModel } from '@/settings/local-model';
import { colors, spacing } from '@/theme';

type Download = NonNullable<LocalModelsDto['download']>;

/** Said before the computer does it: how much it takes, and that it goes on alone. */
function askToDownload({ name, bytes }: LocalModelDto, download: () => void): void {
  Alert.alert(`Download ${name}?`, `About ${sizeText(bytes)} on the computer’s disk. It goes on there even if you leave.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Download', onPress: download },
  ]);
}

function Progress({ download: { name, done, total } }: { download: Download }) {
  const share = total > 0 ? (done / total) * 100 : 0;
  return (
    <View style={styles.track} accessibilityRole="progressbar" accessibilityLabel={`Download of ${name}`} accessibilityValue={{ min: 0, max: 100, now: Math.floor(share) }}>
      <View style={[styles.done, { width: `${share}%` }]} />
    </View>
  );
}

function Model({ model, download, isUsed }: { model: LocalModelDto; download: Download | null; isUsed: boolean }) {
  const { name, about, isInstalled } = model;
  const [refused, setRefused] = useState<string | null>(null);
  const isComing = download?.name === name;
  const bring = (what: string | null) => {
    setRefused(null);
    void bringModel(what).then(setRefused);
  };
  return (
    <View style={styles.model}>
      <View style={styles.names}>
        <Text style={styles.name}>{name}</Text>
        {isUsed && isInstalled ? <Text style={styles.used}>In use</Text> : null}
      </View>
      <Hint>{modelSize(model, download)}</Hint>
      {isComing ? <Progress download={download} /> : null}
      {about ? <Hint>{about}</Hint> : null}
      <ErrorText>{refused}</ErrorText>
      {isComing ? <FactoryButton label="Cancel" accessibilityLabel={`Cancel the download of ${name}`} onPress={() => bring(null)} /> : null}
      {isInstalled || isComing ? null : <FactoryButton label="Download" accessibilityLabel={`Download ${name}`} disabled={download !== null} onPress={() => askToDownload(model, () => bring(name))} />}
    </View>
  );
}

/** A command given to the chosen model, and whether it understood. */
function TryModel() {
  const [said, setSaid] = useState<{ ok: boolean; text: string } | 'waiting' | null>(null);
  const start = () => {
    setSaid('waiting');
    void tryModel().then(setSaid);
  };
  return (
    <>
      <FactoryButton label="Try the model" disabled={said === 'waiting'} onPress={start} />
      {said === 'waiting' ? <Hint>The first time it takes longer: the model is read into the memory…</Hint> : null}
      {said !== null && said !== 'waiting' ? said.ok ? <Hint>{said.text}</Hint> : <ErrorText>{said.text}</ErrorText> : null}
    </>
  );
}

/** Voice › Model for commands: what the computer has and what it can download, and a try of the chosen one. It is picked over the list. */
export function LocalModels({ state, chosen }: { state: LocalModelsDto; chosen: string }) {
  const { all = [], download = null, isRunning, problem } = state;
  if (!isRunning) return null;
  return (
    <>
      {all.map((model) => (
        <Model key={model.name} model={model} download={download} isUsed={model.name === chosen} />
      ))}
      {chosen && !problem && !download ? <TryModel key={chosen} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  model: { gap: spacing.xs, padding: spacing.md, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, alignItems: 'flex-start', alignSelf: 'stretch' },
  names: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  name: { color: colors.text, fontSize: 15, fontWeight: '600' },
  used: { color: colors.running, fontSize: 12, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2, backgroundColor: colors.raised },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.raised, alignSelf: 'stretch' },
  done: { height: 4, backgroundColor: colors.accent },
});
