// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an app outside Axiboard may do: its name, its level, whether it reads the sessions, and the projects it sees.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Chips, ErrorText, Field, Hint, Label, PrimaryButton, SwitchRow } from '@/components/form';
import { spacing } from '@/theme';
import { CLIENT_LEVELS, EXTERNAL_WORDS as WORDS, NAME_MAX, type ClientSpec } from '@axiboard/shared/external-apps';

type Projects = readonly { id: string; name: string }[];
type Change = (part: Partial<ClientSpec>) => void;

const LEVELS = CLIENT_LEVELS.map(({ value, label }) => ({ key: value, label }));

function ProjectChoice({ spec, projects, change }: { spec: ClientSpec; projects: Projects; change: Change }) {
  const pick = (id: string, isOn: boolean) => change({ projectIds: [...spec.projectIds.filter((other) => other !== id), ...(isOn ? [id] : [])] });
  return (
    <>
      <Label>{WORDS.projects}</Label>
      <Hint>{WORDS.projectsHelp}</Hint>
      <SwitchRow label={WORDS.everyProject} value={spec.everyProject} onChange={(everyProject) => change({ everyProject })} />
      {spec.everyProject ? null : projects.map(({ id, name }) => <SwitchRow key={id} label={name} value={spec.projectIds.includes(id)} onChange={(isOn) => pick(id, isOn)} />)}
    </>
  );
}

interface Props {
  /** The app as it is, or a new one. */
  spec: ClientSpec;
  projects: Projects;
  saveLabel: string;
  /** Saves it; gives back why it cannot be, or ''. */
  save: (spec: ClientSpec) => Promise<string>;
}

export function AppForm({ spec: first, projects, saveLabel, save }: Props) {
  const [spec, setSpec] = useState(first);
  const [problem, setProblem] = useState('');
  const [isBusy, setBusy] = useState(false);
  const change: Change = (part) => setSpec((before) => ({ ...before, ...part }));
  const submit = async () => {
    setBusy(true);
    setProblem(await save(spec));
    setBusy(false);
  };
  return (
    <View style={styles.form}>
      <Label>Name</Label>
      <Field value={spec.name} onChangeText={(name) => change({ name })} placeholder="Claude on my phone" accessibilityLabel="Name" maxLength={NAME_MAX} autoCapitalize="sentences" />
      <Hint>{WORDS.nameHelp}</Hint>
      <Label>What it may do</Label>
      <Chips items={LEVELS} selected={spec.level} onSelect={(level) => change({ level })} />
      <Hint>{CLIENT_LEVELS.find(({ value }) => value === spec.level)?.help}</Hint>
      <SwitchRow label={WORDS.reads} help={WORDS.readsHelp} value={spec.readsContent} onChange={(readsContent) => change({ readsContent })} />
      <ProjectChoice spec={spec} projects={projects} change={change} />
      <ErrorText>{problem}</ErrorText>
      <PrimaryButton label={saveLabel} busy={isBusy} onPress={() => void submit()} />
    </View>
  );
}

const styles = StyleSheet.create({ form: { gap: spacing.xs, paddingHorizontal: spacing.lg, paddingBottom: spacing.md } });
