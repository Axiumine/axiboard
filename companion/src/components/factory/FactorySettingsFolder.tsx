// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Chips, ErrorText, Field, MONO, SwitchRow } from '@/components/form';
import { factoryPreflight } from '@/factory/queries';
import { folderFields, preflightView, type PreflightView } from '@/factory/settings-model';
import { colors, spacing } from '@/theme';
import { FIELD_TEXT, FORM_TEXT, SWITCH_TEXT } from '@axiboard/shared/factory-field-text';
import type { FolderDraft } from '@axiboard/shared/factory-settings-draft';
import type { FolderView } from '@axiboard/shared/factory-types';
import { FactoryButton } from './FactoryButton';
import { FieldBlock } from './FactorySettingsBox';

/** What the check of the folder found: each finding marked, and how far jobs may go. */
function Preflight({ view }: { view: PreflightView }) {
  return (
    <View style={styles.result}>
      {view.items.map((item) => (
        <Text key={item.key} style={[styles.item, item.kind === 'failed' && { color: colors.danger }, item.kind === 'ok' && { color: colors.running }]}>
          {item.mark} {item.text}
        </Text>
      ))}
      {view.note ? <Text style={styles.note}>{view.note}</Text> : null}
      <Text style={styles.level}>{view.level}</Text>
    </View>
  );
}

/** Check this folder: the computer looks at it and says whether jobs can run in it, and how far they may go. */
function Check({ projectId, folder }: { projectId: string; folder: string }) {
  const [result, setResult] = useState<PreflightView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(preflightView(await factoryPreflight(projectId, folder)));
    } catch (err: any) {
      setResult(null);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.check}>
      <View style={styles.row}>
        <FactoryButton
          label={FORM_TEXT.checkFolder}
          disabled={busy}
          onPress={() => {
            void check();
          }}
        />
      </View>
      <ErrorText>{error}</ErrorText>
      {result ? <Preflight view={result} /> : null}
    </View>
  );
}

/** The settings of one git folder of the project, and the button that checks the folder can take factory jobs. */
export function FactorySettingsFolder({ projectId, folder, draft, view, onChange }: { projectId: string; folder: string; draft: FolderDraft; view: FolderView | undefined; onChange: (patch: Partial<FolderDraft>) => void }) {
  const fields = folderFields(draft, view);
  return (
    <View style={styles.folder}>
      <Text style={styles.path} selectable>
        {folder}
      </Text>
      <FieldBlock label={FIELD_TEXT.checkCommand.label} hint={fields.checkHint}>
        <Field mono value={draft.checkCommand} placeholder={fields.checkPlaceholder} onChangeText={(checkCommand) => onChange({ checkCommand })} accessibilityLabel="Check command" />
      </FieldBlock>
      <FieldBlock label={FIELD_TEXT.setupCommand.label} hint={FIELD_TEXT.setupCommand.hint}>
        <Field mono value={draft.setupCommand} onChangeText={(setupCommand) => onChange({ setupCommand })} accessibilityLabel="Setup command" />
      </FieldBlock>
      {view?.screenshots ? (
        <FieldBlock label={FIELD_TEXT.screenshotCommand.label} hint={FIELD_TEXT.screenshotCommand.hint}>
          <Field mono value={draft.screenshotCommand ?? ''} onChangeText={(screenshotCommand) => onChange({ screenshotCommand })} accessibilityLabel="Screenshot command" />
        </FieldBlock>
      ) : null}
      <FieldBlock label={FIELD_TEXT.baseBranch.label} hint={fields.baseHint}>
        <Field mono value={draft.baseBranch} placeholder={fields.basePlaceholder} onChangeText={(baseBranch) => onChange({ baseBranch })} accessibilityLabel="Base branch" />
      </FieldBlock>
      <FieldBlock label={FIELD_TEXT.commitStyle.label}>
        <Chips items={fields.commitStyles.map(({ key, label }) => ({ key: key as FolderDraft['commitStyle'], label }))} selected={draft.commitStyle} onSelect={(commitStyle) => onChange({ commitStyle })} />
      </FieldBlock>
      <FieldBlock label={FIELD_TEXT.protectedPaths.label} hint={fields.protectedHint}>
        <Field mono multiline value={draft.protectedPaths} onChangeText={(protectedPaths) => onChange({ protectedPaths })} accessibilityLabel="Protected paths" />
        {fields.builtIn ? <BuiltIn title={fields.builtIn.title} paths={fields.builtIn.paths} /> : null}
      </FieldBlock>
      <FieldBlock label={FIELD_TEXT.worktreeGraph.label} hint={FIELD_TEXT.worktreeGraph.hint}>
        <SwitchRow label={SWITCH_TEXT.worktreeGraph} value={draft.worktreeGraph} onChange={(worktreeGraph) => onChange({ worktreeGraph })} />
      </FieldBlock>
      {view?.reviewSwitches ? <Review draft={draft} onChange={onChange} /> : null}
      <Check projectId={projectId} folder={folder} />
    </View>
  );
}

/** The switches of the review of a folder, which only a newer computer knows. */
function Review({ draft, onChange }: { draft: FolderDraft; onChange: (patch: Partial<FolderDraft>) => void }) {
  return (
    <FieldBlock label={FIELD_TEXT.review.label} hint={FIELD_TEXT.review.hint}>
      <SwitchRow label={SWITCH_TEXT.leaveLockFilesOut} value={draft.leaveLockFilesOut !== false} onChange={(leaveLockFilesOut) => onChange({ leaveLockFilesOut })} />
      <SwitchRow label={SWITCH_TEXT.askOnTestRemoval} value={draft.askOnTestRemoval !== false} onChange={(askOnTestRemoval) => onChange({ askOnTestRemoval })} />
    </FieldBlock>
  );
}

/** The built-in protected paths: always on, folded, and only to read. */
function BuiltIn({ title, paths }: { title: string; paths: readonly string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Text style={styles.fold} onPress={() => setOpen(!open)} accessibilityRole="button">
        {open ? '▾' : '▸'} {title}
      </Text>
      {open
        ? paths.map((path) => (
            <Text key={path} style={styles.code}>
              {path}
            </Text>
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  folder: { marginTop: spacing.lg, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  path: { color: colors.text, fontFamily: MONO, fontSize: 13 },
  check: { marginTop: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row' },
  result: { gap: 4 },
  item: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  note: { color: colors.textFaint, fontSize: 12 },
  level: { color: colors.text, fontSize: 13, fontWeight: '600' },
  fold: { color: colors.accent, fontSize: 13, paddingVertical: spacing.xs },
  code: { color: colors.textDim, fontFamily: MONO, fontSize: 12, paddingLeft: spacing.md },
});
