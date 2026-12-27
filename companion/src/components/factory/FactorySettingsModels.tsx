// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chips, Field, Hint, Label, SelectRow } from '@/components/form';
import { chooseStageProvider, setCodexModel, setOpenRouterModel, setStageAlias, stageRows, type StageControl, type StageRow } from '@/factory/settings-stage-model';
import { colors, spacing } from '@/theme';
import { FIELD_TEXT } from '@axiboard/shared/factory-field-text';
import type { Draft } from '@axiboard/shared/factory-settings-draft';
import type { FactorySettings, ModelAlias, ProviderStage, ProviderStatus, StageProvider } from '@axiboard/shared/factory-types';
import { FieldBlock } from './FactorySettingsBox';
import { FactoryModelPicker } from './FactoryModelPicker';

type Props = { draft: Draft; settings: FactorySettings; providers: ProviderStatus | undefined; onChange: (patch: Partial<Draft>) => void };

/** The model control of one stage: a Claude model, the words of a reviewer, a Codex model typed, or an OpenRouter model picked. */
function Control({ row, onModel, onPickOpenRouter }: { row: StageRow; onModel: (text: string) => void; onPickOpenRouter: () => void }) {
  const control: StageControl = row.control;
  switch (control.kind) {
    case 'review':
      return <Hint>{control.text}</Hint>;
    case 'claude':
      return <SelectRow title={`Model for ${row.stage}`} choices={control.options} selected={control.value} onSelect={onModel} />;
    case 'codex':
      return (
        <>
          <Field value={control.value} placeholder={control.placeholder} onChangeText={onModel} accessibilityLabel={`Model for ${row.stage}`} />
          <Chips items={control.suggestions.map((model) => ({ key: model, label: model }))} selected={control.value} onSelect={onModel} />
        </>
      );
    case 'opencode':
      return (
        <Pressable onPress={onPickOpenRouter} style={({ pressed }) => [styles.pick, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={`Model for ${row.stage}`}>
          <Text style={[styles.pickText, control.value === undefined && { color: colors.textFaint }]} numberOfLines={1}>
            {control.label}
          </Text>
        </Pressable>
      );
  }
}

/** One stage: who runs it (a provider that cannot be chosen says why), on which model, and what the stage is for. */
function Stage({ row, draft, onChange, onPick }: { row: StageRow; draft: Draft; onChange: Props['onChange']; onPick: (stage: ProviderStage) => void }) {
  const { stage } = row;
  const reasons = new Map(row.choices.map((choice) => [choice.key, choice.reason]));
  const model = (text: string) => onChange(row.control.kind === 'claude' && stage !== 'review' ? setStageAlias(draft, stage, text as ModelAlias) : setCodexModel(draft, stage, text));
  return (
    <View style={styles.stage}>
      <Label>{stage}</Label>
      <SelectRow title={`Provider for ${stage}`} choices={row.choices} selected={row.provider} onSelect={(next) => onChange(chooseStageProvider(draft, stage, next as StageProvider))} disabledReason={(choice) => reasons.get(choice.key) ?? ''} />
      <Control row={row} onModel={model} onPickOpenRouter={() => onPick(stage)} />
      <Hint>{row.help}</Hint>
      {row.note === undefined ? null : <Hint>{row.note}</Hint>}
    </View>
  );
}

/** Who runs each stage and on which model: the desktop's model rows, one for each stage. */
export function FactorySettingsModels({ draft, settings, providers, onChange }: Props) {
  const [picking, setPicking] = useState<ProviderStage | null>(null);
  const rows = stageRows(draft, settings, providers);
  const current = picking === null ? null : rows.find((row) => row.stage === picking)?.control;
  return (
    <FieldBlock label={FIELD_TEXT.models.label} hint={FIELD_TEXT.models.hint}>
      {rows.map((row) => (
        <Stage key={row.stage} row={row} draft={draft} onChange={onChange} onPick={setPicking} />
      ))}
      {picking !== null && current?.kind === 'opencode' ? <FactoryModelPicker current={current.current} onPick={(id) => onChange(setOpenRouterModel(draft, picking, id))} onClose={() => setPicking(null)} /> : null}
    </FieldBlock>
  );
}

const styles = StyleSheet.create({
  stage: { gap: spacing.xs, marginBottom: spacing.md },
  pick: { minHeight: 44, justifyContent: 'center', borderRadius: 8, paddingHorizontal: spacing.md, backgroundColor: colors.raised },
  pickText: { color: colors.text, fontSize: 15 },
});
