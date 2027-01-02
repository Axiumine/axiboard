// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The address and the token of an app outside Axiboard, with where they go. The token is shown this once, on the device that
// made it: it is in the state of the section alone, and goes with it.
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { Code, Hint, Label } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { colors, spacing } from '@/theme';
import { EXTERNAL_WORDS as WORDS, addressToGive, claudeCodeCommand, headerOf, type ExternalAddress } from '@axiboard/shared/external-apps';

function Copied({ label, text, onCopy }: { label: string; text: string; onCopy?: () => void }) {
  const [isDone, setDone] = useState(false);
  const copy = () =>
    void Clipboard.setStringAsync(text).then(() => {
      setDone(true);
      onCopy?.();
    });
  return (
    <View>
      <Label>{label}</Label>
      <View style={styles.copy}>
        <Text style={styles.text} selectable>
          <Code>{text}</Code>
        </Text>
        <FactoryButton label={isDone ? 'Copied' : 'Copy'} accessibilityLabel={`Copy: ${label}`} onPress={copy} />
      </View>
    </View>
  );
}

export function TokenSheet({ name, token, addresses, onClose }: { name: string; token: string; addresses: readonly ExternalAddress[]; onClose: () => void }) {
  const [isCopied, setCopied] = useState(false);
  const [isWarned, setWarned] = useState(false);
  const address = addressToGive(addresses);
  const copied = () => setCopied(true);
  // A tap beside the sheet closes it too, and the token is gone with it: the first time says so.
  const close = () => (isCopied || isWarned ? onClose() : setWarned(true));
  return (
    <Sheet visible title={`Connect ${name}`} onClose={close} closeLabel="Done">
      <View style={styles.body}>
        <Text style={styles.notice}>{WORDS.tokenOnce}</Text>
        {address === undefined ? <Hint>There is no address yet: set up Cloudflare or ngrok at the computer, in Mobile access, then copy the address from here in Settings.</Hint> : <Copied label="Address" text={address} />}
        <Copied label={WORDS.header} text={headerOf(token)} onCopy={copied} />
        <Hint>In Claude (web, computer or phone): in the settings, under Connectors, add a custom connector with the address, and a request header named Authorization with the value above. Give it a name other than “axiboard”, which the sessions of Axiboard use for their own tools.</Hint>
        <Hint>{WORDS.otherApps}</Hint>
        {address === undefined ? null : <Copied label={WORDS.claudeCode} text={claudeCodeCommand(address, token)} onCopy={copied} />}
        {isWarned && !isCopied ? (
          <Text style={styles.warning} accessibilityLiveRegion="assertive">
            You have not copied the token. Done closes this all the same, and then only a new token helps.
          </Text>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  notice: { color: colors.text, fontSize: 15, lineHeight: 20 },
  warning: { color: colors.attention, fontSize: 15, lineHeight: 20 },
  copy: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  text: { flex: 1, color: colors.text },
});
