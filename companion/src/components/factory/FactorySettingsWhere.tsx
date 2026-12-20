// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Field, SelectRow } from '@/components/form';
import { defaultFolderChoices } from '@/factory/settings-model';
import { FIELD_TEXT } from '@axiboard/shared/factory-field-text';
import type { Draft } from '@axiboard/shared/factory-settings-draft';
import { FieldBlock } from './FactorySettingsBox';

/** Where jobs go: the default folder, the label that puts a GitHub issue in the factory, and the bots whose label counts. */
export function FactorySettingsWhere({ draft, folders, automatic, onChange }: { draft: Draft; folders: readonly string[]; automatic: string | null; onChange: (patch: Partial<Draft>) => void }) {
  return (
    <>
      <FieldBlock label={FIELD_TEXT.defaultFolder.label} hint={FIELD_TEXT.defaultFolder.hint}>
        <SelectRow title={FIELD_TEXT.defaultFolder.label} choices={defaultFolderChoices(folders, automatic)} selected={draft.defaultFolder} onSelect={(defaultFolder) => onChange({ defaultFolder })} />
      </FieldBlock>
      <FieldBlock label={FIELD_TEXT.issueLabel.label} hint={FIELD_TEXT.issueLabel.hint}>
        <Field value={draft.issueLabel} onChangeText={(issueLabel) => onChange({ issueLabel })} accessibilityLabel={FIELD_TEXT.issueLabel.label} />
      </FieldBlock>
      <FieldBlock label={FIELD_TEXT.trustedBots.label} hint={FIELD_TEXT.trustedBots.hint}>
        <Field value={draft.trustedBots} onChangeText={(trustedBots) => onChange({ trustedBots })} accessibilityLabel={FIELD_TEXT.trustedBots.label} />
      </FieldBlock>
    </>
  );
}
