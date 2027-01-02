// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs › Apps outside Axiboard: whether an app such as Claude may use Axiboard's tools from the Internet, at which
// address, and which apps may do what, as in the computer's own settings. Each change is saved at once.
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { Code, ErrorText, Hint, Label, SwitchRow } from '@/components/form';
import { Section, SectionLink } from '@/components/project/Section';
import { Sheet } from '@/components/Sheet';
import { SettingRow } from '@/components/settings/found';
import { changeApps, useExternalApps, useExternalAppsOffered } from '@/external-apps/queries';
import { relativeTime } from '@/sessions/model';
import { EXTERNAL_APPS } from '@/settings/rows';
import { request } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { EXTERNAL_WORDS as WORDS, NEW_APP, TUNNEL_NAMES, describeClient, type ClientSpec, type ExternalAddress, type ExternalAppsState, type ExternalClient } from '@axiboard/shared/external-apps';
import type { ExternalAppMade } from '@axiboard/shared/remote/dto-computer';
import { AppForm } from './AppForm';
import { TokenSheet } from './TokenSheet';

function Address({ address: { tunnel, url, isUp } }: { address: ExternalAddress }) {
  const [isCopied, setCopied] = useState(false);
  return (
    <View style={styles.row}>
      <View style={styles.words}>
        <Label>{`Address through ${TUNNEL_NAMES[tunnel]}`}</Label>
        <Text style={styles.text} selectable>
          <Code>{url}</Code>
        </Text>
        <Hint>{isUp ? WORDS.isUp : WORDS.isDown}</Hint>
      </View>
      <FactoryButton label={isCopied ? 'Copied' : 'Copy'} accessibilityLabel={`Copy the address through ${TUNNEL_NAMES[tunnel]}`} onPress={() => void Clipboard.setStringAsync(url).then(() => setCopied(true))} />
    </View>
  );
}

const usedAt = (at: number): string => relativeTime(new Date(at).toISOString());

interface AppActions {
  edit: () => void;
  renew: () => void;
  remove: () => void;
}

function AppRow({ client, edit, renew, remove }: AppActions & { client: ExternalClient }) {
  return (
    <View style={styles.app}>
      <Text style={styles.name}>{client.name}</Text>
      <Hint>{describeClient(client, usedAt)}</Hint>
      <View style={styles.buttons}>
        <FactoryButton label="Edit" accessibilityLabel={`Edit: ${client.name}`} onPress={edit} />
        <FactoryButton label="New token" accessibilityLabel={`New token: ${client.name}`} onPress={renew} />
        <FactoryButton label="Remove" accessibilityLabel={`Remove: ${client.name}`} danger onPress={remove} />
      </View>
    </View>
  );
}

function ask(title: string, message: string, yes: string, act: () => void): void {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: yes, style: 'destructive', onPress: act },
  ]);
}

type Made = Extract<ExternalAppMade, { token: string }>;
type Open = { kind: 'app'; client: ExternalClient | null } | { kind: 'token'; made: Made } | null;

/** The apps, with what adds one, changes it and shows its token. */
function useApps() {
  const [open, setOpen] = useState<Open>(null);
  const [problem, setProblem] = useState('');
  /** Makes a token, and shows it here. */
  const make = (call: () => Promise<ExternalAppMade>) =>
    changeApps(async () => {
      const made = await call();
      if ('token' in made) setOpen({ kind: 'token', made });
      return made;
    });
  const save = async (client: ExternalClient | null, spec: ClientSpec): Promise<string> => {
    if (!client) return make(() => request('add-external-app', [spec]));
    const why = await changeApps(() => request('update-external-app', [client.id, spec]));
    if (!why) setOpen(null);
    return why;
  };
  const renew = ({ id, name }: ExternalClient) => ask(`Give ${name} a new token?`, WORDS.renewHelp, 'New token', () => void make(() => request('renew-external-app', [id])).then(setProblem));
  const remove = ({ id, name }: ExternalClient) => ask(`Remove ${name}?`, WORDS.removeHelp, 'Remove', () => void changeApps(() => request('remove-external-app', [id])).then(setProblem));
  return { open, setOpen, problem, save, renew, remove };
}

function Apps({ state: { addresses, clients, projects } }: { state: ExternalAppsState }) {
  const { open, setOpen, problem, save, renew, remove } = useApps();
  const close = () => setOpen(null);
  return (
    <>
      {clients.map((client) => (
        <AppRow key={client.id} client={client} edit={() => setOpen({ kind: 'app', client })} renew={() => renew(client)} remove={() => remove(client)} />
      ))}
      <ErrorText>{problem}</ErrorText>
      <Hint>{clients.length ? WORDS.hasApps : WORDS.noApps}</Hint>
      <SectionLink label="Add an app…" onPress={() => setOpen({ kind: 'app', client: null })} />
      {open?.kind === 'app' ? (
        <Sheet visible title={open.client ? 'Edit the app' : 'Add an app'} onClose={close}>
          <AppForm spec={specOf(open.client)} projects={projects} saveLabel={open.client ? 'Save' : 'Add'} save={(spec) => save(open.client, spec)} />
        </Sheet>
      ) : null}
      {open?.kind === 'token' ? <TokenSheet name={open.made.name} token={open.made.token} addresses={addresses} onClose={close} /> : null}
    </>
  );
}

/** Only what the user chooses for an app: the computer takes nothing else. */
function specOf(client: ExternalClient | null): ClientSpec {
  const { name, level, readsContent, everyProject, projectIds } = client ?? NEW_APP;
  return { name, level, readsContent, everyProject, projectIds: [...projectIds] };
}

export function ExternalAppsSection() {
  const isOffered = useExternalAppsOffered();
  const state = useExternalApps();
  const [problem, setProblem] = useState('');
  if (!isOffered) return null;
  const turn = (isOn: boolean) => void changeApps(() => request('set-external-apps-on', [isOn])).then(setProblem);
  return (
    <Section title={WORDS.section}>
      <SettingRow id={EXTERNAL_APPS.id}>
        <SwitchRow label={WORDS.allow} help={WORDS.allowHelp} value={state?.isOn ?? false} disabled={!state} onChange={turn} />
      </SettingRow>
      <ErrorText>{problem}</ErrorText>
      {state?.isOn ? (
        <>
          {state.addresses.map((address) => (
            <Address key={address.tunnel} address={address} />
          ))}
          {state.addresses.length ? null : <Hint>An app needs an address on the Internet: set up Cloudflare or ngrok at the computer, in Mobile access.</Hint>}
          <Apps state={state} />
        </>
      ) : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  words: { flex: 1, minWidth: 0 },
  text: { color: colors.text },
  app: { gap: spacing.xs, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: spacing.sm },
  name: { color: colors.text, fontSize: 15 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
