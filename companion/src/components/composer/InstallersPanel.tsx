// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { installerAction, useInstallers } from '@/catalog/installers';
import { Chips, SwitchRow } from '@/components/form';
import { KButton, KError, KLoading, kstyles } from '@/components/knowledge/parts';
import { act } from '@/projects/queries';
import { colors, spacing } from '@/theme';
import type { DeviceInstaller, DeviceInstallerRun, DeviceInstallers, DeviceInstallerSettings } from '@axiboard/shared/remote/dto-installers';

// The desktop's Installers tab of the Commands palette, and its page of
// Settings but for the prompt: what can be installed, install or update it in
// this session or in the background, remove it from the list.

const CLIS = ['claude', 'codex', 'opencode'] as const;
const CLI_NAMES: Record<string, string> = { session: "The session's CLI", claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };
const RUNS: Record<DeviceInstallerRun['status'], { badge?: string; words: string }> = {
  waiting: { badge: 'Waiting', words: 'Waiting for another install to end.' },
  running: { badge: 'Installing…', words: 'Installing' },
  installed: { badge: 'Installed', words: 'Installed' },
  already: { badge: 'Installed', words: 'Already installed' },
  failed: { badge: 'Failed', words: 'Not installed' },
  cancelled: { words: 'Cancelled' },
  interrupted: { words: 'Interrupted: Axiboard was closed' },
};
const SCOPES = [
  { key: 'recommended', label: 'As the project recommends' },
  { key: 'user', label: 'For me, in every project' },
  { key: 'project', label: 'Only in this project' },
] as const;
const TIMEOUTS = [5, 15, 30, 60];

export type InstallerTarget = {
  sessionId: string;
  /** The CLI of the session, or the one picked for a terminal. */
  cli: string;
  /** Put text in the message box; null where the session is a plain terminal. */
  insert: ((prompt: string) => void) | null;
  /** Type it and send it; null while it cannot. */
  run: ((prompt: string) => void) | null;
};

const fail = (title: string) => (err: unknown) => Alert.alert(title, err instanceof Error ? err.message : String(err));

export function InstallersPanel(target: InstallerTarget) {
  const list = useInstallers();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const data = list.data;
  if (!data)
    return list.error ? (
      <View style={kstyles.page}>
        <KError error={list.error} />
      </View>
    ) : (
      <KLoading text="Loading installers…" />
    );

  const categories = [...new Set(data.installers.map((i) => i.category))].sort((a, b) => a.localeCompare(b));
  const words = query.trim().toLowerCase().split(/\s+/);
  const shown = data.installers.filter((i) => (!category || i.category === category) && words.every((w) => `${i.name} ${i.owner} ${i.category} ${i.description}`.toLowerCase().includes(w)));

  return (
    <ScrollView style={styles.fill} contentContainerStyle={kstyles.page} keyboardShouldPersistTaps="handled">
      <TextInput disableFullscreenUI style={kstyles.input} value={query} onChangeText={setQuery} placeholder="Search installers" placeholderTextColor={colors.textFaint} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search installers" />
      <Chips items={[{ key: '', label: 'All' }, ...categories.map((c) => ({ key: c, label: c }))]} selected={category} onSelect={setCategory} />
      {shown.map((entry) => (
        <Entry key={entry.id} entry={entry} data={data} target={target} open={openId === entry.id} onToggle={() => setOpenId(openId === entry.id ? null : entry.id)} />
      ))}
      {shown.length ? null : <Text style={kstyles.help}>{data.installers.length ? 'Nothing matches.' : 'No installers. Restore the defaults below.'}</Text>}
      <Settings data={data} />
    </ScrollView>
  );
}

function Entry({ entry, data, target, open, onToggle }: { entry: DeviceInstaller; data: DeviceInstallers; target: InstallerTarget; open: boolean; onToggle: () => void }) {
  const run = data.runs[entry.id];
  const badge = run ? RUNS[run.status].badge : undefined;
  return (
    <View style={styles.entry}>
      <Text style={styles.name} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        {entry.name}{' '}
        <Text style={kstyles.help}>
          {entry.owner}
          {badge ? ` · ${badge}` : ''}
        </Text>
      </Text>
      <Text style={kstyles.help} numberOfLines={open ? undefined : 1} onPress={onToggle}>
        {entry.description}
      </Text>
      {open ? <Details entry={entry} data={data} target={target} /> : null}
    </View>
  );
}

/** The ways to install the entry open, how its last run ended, and Delete. Everything that runs asks first. */
function Details({ entry, data, target }: { entry: DeviceInstaller; data: DeviceInstallers; target: InstallerTarget }) {
  const run = data.runs[entry.id];
  const busy = run?.status === 'waiting' || run?.status === 'running';
  const installed = run?.status === 'installed' || run?.status === 'already';
  const sessionCli = CLIS.find((c) => c === target.cli) ?? 'claude';
  const engine = data.settings.engine === 'session' ? sessionCli : data.settings.engine;

  const withPrompt = async (then: (prompt: string) => void) => {
    const { prompt } = await act<{ prompt: string }>('get-installer-prompt', [entry.id, sessionCli]);
    then(prompt);
  };
  const insert = () => {
    withPrompt((prompt) => target.insert?.(prompt)).catch(fail('Not inserted'));
  };
  const runHere = () =>
    Alert.alert(`Run the install of ${entry.name}?`, `The install prompt is typed in this session and sent. ${CLI_NAMES[sessionCli]} follows the steps of ${entry.url}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Run',
        onPress: () => {
          withPrompt((prompt) => target.run?.(prompt)).catch(fail('Not run'));
        },
      },
    ]);
  const background = () =>
    Alert.alert(
      `${installed ? 'Update' : 'Install'} ${entry.name} in the background?`,
      `${CLI_NAMES[engine]} follows the steps of ${entry.url} in this session's folder, on the computer, out of sight and with every permission given. It cannot ask you anything. It is stopped after ${data.settings.timeoutMin} minutes.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: installed ? 'Update' : 'Install',
          onPress: () => {
            installerAction('run-installer', [entry.id, { sessionId: target.sessionId, cli: sessionCli }]).catch(fail('Not started'));
          },
        },
      ],
    );
  const remove = () =>
    Alert.alert(`Delete ${entry.name} from the list?`, entry.origin === 'own' ? 'It cannot be brought back.' : 'Restore defaults brings it back.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          installerAction('delete-installer', [entry.id]).catch(fail('Not deleted'));
        },
      },
    ]);

  return (
    <View style={styles.details}>
      <Text style={kstyles.help} selectable>
        {entry.category} · {entry.url}
      </Text>
      {run ? (
        <Text style={styles.run} selectable>
          {RUNS[run.status].words}
          {run.endedAt === null ? '' : ` · ${new Date(run.endedAt).toLocaleString()} · ${CLI_NAMES[run.cli] ?? run.cli} · ${run.folder}`}
          {run.summary ? `\n${run.summary}` : ''}
        </Text>
      ) : null}
      <View style={styles.buttons}>
        {target.insert ? <KButton label="Insert" primary onPress={insert} /> : null}
        {target.insert ? <KButton label="Run" disabled={!target.run} onPress={runHere} /> : null}
        {busy ? (
          <KButton
            label="Cancel install"
            onPress={() => {
              installerAction('cancel-installer', [entry.id]).catch(fail('Not cancelled'));
            }}
          />
        ) : (
          <KButton label={installed ? 'Update in background' : 'Run in background'} onPress={background} />
        )}
        <KButton
          label="Open link"
          onPress={() => {
            Linking.openURL(entry.url).catch(() => {});
          }}
        />
        <KButton label="Delete" danger onPress={remove} />
      </View>
    </View>
  );
}

function Settings({ data }: { data: DeviceInstallers }) {
  const [open, setOpen] = useState(false);
  const { settings } = data;
  const save = (changes: Partial<DeviceInstallerSettings>) => {
    installerAction('set-installer-settings', [changes]).catch(fail('Not saved'));
  };
  const restore = () =>
    Alert.alert("Restore the app's installers?", 'What you changed in them is lost. Your own installers stay.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Restore',
        style: 'destructive',
        onPress: () => {
          installerAction('restore-default-installers', []).catch(fail('Not restored'));
        },
      },
    ]);
  if (!open)
    return (
      <View style={styles.buttons}>
        <KButton label="Installer settings…" onPress={() => setOpen(true)} />
      </View>
    );
  return (
    <View style={styles.entry}>
      <SwitchRow label="Ask before running" help="On the computer, Run and Run in background ask first. From here they always do." value={settings.confirm} onChange={(confirm) => save({ confirm })} />
      <Text style={kstyles.help}>Where to install</Text>
      <Chips items={SCOPES} selected={settings.scope} onSelect={(scope) => save({ scope })} />
      <Text style={kstyles.help}>CLI for installs in the background</Text>
      <Chips items={(['session', ...data.clis] as DeviceInstallerSettings['engine'][]).map((key) => ({ key, label: CLI_NAMES[key] }))} selected={settings.engine} onSelect={(engine) => save({ engine })} />
      <Text style={kstyles.help}>Time limit of an install in the background</Text>
      <Chips items={TIMEOUTS.map((m) => ({ key: String(m), label: `${m} min` }))} selected={String(settings.timeoutMin)} onSelect={(m) => save({ timeoutMin: Number(m) })} />
      <Text style={kstyles.help}>Adding and editing entries, the install prompt and the list&apos;s files are on the computer.</Text>
      {data.changedDefaults ? (
        <View style={styles.buttons}>
          <KButton label="Restore defaults" onPress={restore} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  entry: { gap: spacing.xs, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  name: { color: colors.text, fontSize: 15, fontWeight: '600' },
  details: { gap: spacing.sm, paddingTop: spacing.xs },
  run: { color: colors.textDim, fontSize: 12.5, lineHeight: 18 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
