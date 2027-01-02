// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { Code, ErrorText, Hint } from '@/components/form';
import { Section, SectionLink } from '@/components/project/Section';
import { useLogOffered } from '@/installation/log';
import { checkAgain, useInstallation, useInstallationSupported, type PartNow } from '@/installation/queries';
import { colors, spacing } from '@/theme';
import { copyText, notChecked, partStateText, summaryOfParts } from '@axiboard/shared/installation';

const HELP = 'What Axiboard works with on the computer. The commands are for a terminal of the computer: nothing here runs them.';

const STATE_COLORS: Readonly<Record<string, string>> = { ok: colors.running, fix: colors.attention };

/** A command to run on the computer, to select or to copy. */
function Command({ label, command }: { label: string; command: string }) {
  const [copied, setCopied] = useState('');
  const copy = () => {
    void Clipboard.setStringAsync(command).then(() => setCopied(command));
  };
  const isCopied = copied === command;
  return (
    <View style={styles.command}>
      <Text style={styles.commandText} selectable>
        <Code>{command}</Code>
      </Text>
      <FactoryButton label={isCopied ? 'Copied' : 'Copy'} accessibilityLabel={`${isCopied ? 'Copied: the' : 'Copy the'} command for ${label}`} onPress={copy} />
    </View>
  );
}

/** A part as the computer found it, with the command that helps, to copy. */
export function PartRow({ part, row, isWaiting }: PartNow) {
  const copy = row ? copyText(row) : '';
  return (
    <View style={styles.row} accessibilityState={{ busy: isWaiting }}>
      <View style={styles.head}>
        <Text style={styles.label}>{part.label}</Text>
        <Text style={[styles.state, { color: (!isWaiting && row && STATE_COLORS[row.state]) || colors.textDim }]}>{partStateText(row, isWaiting)}</Text>
      </View>
      {copy ? <Hint>{copy}</Hint> : null}
      {row ? <Text style={styles.text}>{row.text}</Text> : null}
      {row?.command ? <Command label={part.label} command={row.command} /> : null}
    </View>
  );
}

/**
 * Whether what Axiboard works with on the computer is in order, in the
 * Application tab, as in the desktop's settings: to read, with the commands to
 * copy. The computer checks when the section is opened. Nothing on a computer
 * that cannot check itself.
 */
export function InstallationSection() {
  const supported = useInstallationSupported();
  const hasLog = useLogOffered();
  const [open, setOpen] = useState(false);
  const { parts, problem } = useInstallation(open);
  if (!supported) return null;
  const check = () => {
    setOpen(true);
    checkAgain();
  };
  const isChecking = open && !problem && (!parts || parts.some(({ isWaiting }) => isWaiting));
  return (
    <Section title="Installation" action={isChecking ? 'Checking…' : open ? 'Check again' : 'Check'} onAction={isChecking ? () => {} : check}>
      <Hint>{HELP}</Hint>
      {open && parts && !problem ? <Text style={styles.summary}>{summaryOfParts(parts)}</Text> : null}
      {open && problem ? <ErrorText>{notChecked(problem)}</ErrorText> : null}
      {open ? parts?.map((one) => <PartRow key={one.part.id} {...one} />) : null}
      {hasLog ? <SectionLink label="Show the log" onPress={() => router.push('/computer-log')} /> : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  summary: { color: colors.text, fontSize: 15, lineHeight: 20, marginTop: spacing.sm },
  row: { paddingVertical: spacing.md, gap: 2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  label: { flex: 1, color: colors.text, fontSize: 15 },
  state: { fontSize: 12 },
  text: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  command: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  commandText: { flex: 1, color: colors.text },
});
