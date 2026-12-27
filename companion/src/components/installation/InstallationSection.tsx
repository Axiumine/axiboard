// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { Code, ErrorText, Hint } from '@/components/form';
import { Section } from '@/components/project/Section';
import { checkAgain, useInstallation, useInstallationSupported, type InstallationNow, type PartNow } from '@/installation/queries';
import { colors, spacing } from '@/theme';
import { copyText, installationSummary, stateLabel } from '@axiboard/shared/installation';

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

function PartRow({ part, row, isWaiting }: PartNow) {
  const copy = row ? copyText(row) : '';
  const said = row ? stateLabel(row.state) : 'Not checked';
  return (
    <View style={styles.row} accessibilityState={{ busy: isWaiting }}>
      <View style={styles.head}>
        <Text style={styles.label}>{part.label}</Text>
        <Text style={[styles.state, { color: (!isWaiting && row && STATE_COLORS[row.state]) || colors.textDim }]}>{isWaiting ? 'Checking…' : said}</Text>
      </View>
      {copy ? <Hint>{copy}</Hint> : null}
      {row ? <Text style={styles.text}>{row.text}</Text> : null}
      {row?.command ? <Command label={part.label} command={row.command} /> : null}
    </View>
  );
}

function summaryOf(parts: NonNullable<InstallationNow['parts']>): string {
  return installationSummary(
    parts.flatMap(({ row, isWaiting }) => (row && !isWaiting ? [row] : [])),
    parts.length,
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
      {open && parts && !problem ? <Text style={styles.summary}>{summaryOf(parts)}</Text> : null}
      {open && problem ? <ErrorText>{`Not everything could be checked. ${problem}`}</ErrorText> : null}
      {open ? parts?.map((one) => <PartRow key={one.part.id} {...one} />) : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  summary: { color: colors.text, fontSize: 14, lineHeight: 20, marginTop: spacing.sm },
  row: { paddingVertical: spacing.md, gap: 2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  label: { flex: 1, color: colors.text, fontSize: 15 },
  state: { fontSize: 12 },
  text: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  command: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  commandText: { flex: 1, color: colors.text },
});
