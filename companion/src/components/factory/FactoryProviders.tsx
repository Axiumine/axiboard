// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Field, Hint, Label, SwitchRow } from '@/components/form';
import { useFactoryRequest } from '@/factory/queries';
import { consentButton, keyAction, keyView, offerChange, providerConsentAction, providersView, revokeQuestion, type ProviderLine } from '@/factory/provider-model';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { AGREE_LABEL } from '@axiboard/shared/factory-consent-text';
import { KEY_TEXT, OFFER_OPENCODE, PROVIDER_CONSENT, PROVIDER_FIELDS, type ConsentProvider } from '@axiboard/shared/factory-provider-text';
import type { FactorySettings, ProviderStatus } from '@axiboard/shared/factory-types';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { FactoryButton } from './FactoryButton';
import { FieldBlock } from './FactorySettingsBox';
import { FactoryEnableSheet } from './FactoryEnableSheet';

type Props = { project: Project; settings: FactorySettings; providers: ProviderStatus | undefined; quota: FactoryStateDto['providerQuota'] };

/** The consent of a provider: what the user agrees to, where the project's code goes, and what it costs. */
function ProviderConsent({ project, provider, onClose }: { project: Project; provider: ConsentProvider; onClose: () => void }) {
  const text = PROVIDER_CONSENT[provider];
  const { busy, error, run } = useFactoryRequest(project.id);
  const agree = async () => {
    if (!busy && (await run(providerConsentAction(provider, true)))) onClose();
  };
  return (
    <FactoryEnableSheet
      title={`${text.title} — ${project.name}`}
      intro={text.intro}
      points={text.points}
      error={error}
      onClose={onClose}
      actions={[
        {
          label: AGREE_LABEL,
          disabled: busy,
          busy,
          onPress: () => {
            void agree();
          },
        },
      ]}
    />
  );
}

/** What a provider is on this computer, its quota, and the button that gives the project's consent or takes it back (after asking). */
function ProviderLineBlock({ project, provider, label, hint, line, props, ask }: { project: Project; provider: ConsentProvider; label: string; hint: string; line: ProviderLine; props: Props; ask: (provider: ConsentProvider) => void }) {
  const { busy, error, run } = useFactoryRequest(project.id);
  const button = consentButton(provider, props.settings, props.providers);
  const press = () => {
    if (!button.given) return ask(provider);
    Alert.alert(revokeQuestion(provider), undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: button.label,
        style: 'destructive',
        onPress: () => {
          void run(providerConsentAction(provider, false));
        },
      },
    ]);
  };
  return (
    <FieldBlock label={label} hint={hint}>
      <Text style={styles.line}>{line.line}</Text>
      {line.quota ? <Text style={styles.quota}>{line.quota}</Text> : null}
      <View style={styles.row}>
        <FactoryButton label={button.label} disabled={busy || button.disabled} onPress={press} />
      </View>
      <ErrorText>{error}</ErrorText>
    </FieldBlock>
  );
}

/** The OpenRouter key: typed once, kept encrypted by the computer, and never shown again. It is held here only while it is typed. */
function OpenRouterKey({ project, saved, unreadable }: { project: Project; saved: boolean; unreadable: boolean }) {
  const [key, setKey] = useState('');
  // What this form did (true after Save, false after Forget), with what the computer held then: it speaks for the key until the
  // state it caused arrives and `saved` is no longer what it was.
  const [did, setDid] = useState<{ was: boolean; value: boolean } | null>(null);
  const done = did !== null && did.was === saved ? did.value : null;
  // The save that has no answer yet: the keychain of the computer may be asking the user for permission.
  const [saving, setSaving] = useState(false);
  const { busy, error, run } = useFactoryRequest(project.id);
  const view = keyView({ saved, unreadable, done, saving });
  const send = async (value: string | null) => {
    setSaving(value !== null);
    const ok = await run(keyAction(value));
    setSaving(false);
    if (ok) {
      setKey('');
      setDid({ was: saved, value: value !== null });
    }
  };
  return (
    <FieldBlock label={KEY_TEXT.label} hint={KEY_TEXT.hint}>
      <Field value={key} onChangeText={setKey} placeholder={view.placeholder} secureTextEntry editable={!saving} autoComplete="off" textContentType="none" accessibilityLabel={KEY_TEXT.label} />
      <View style={styles.actions}>
        <FactoryButton
          label={view.saveLabel}
          disabled={busy || key.trim() === ''}
          onPress={() => {
            void send(key);
          }}
        />
        {view.has ? (
          <FactoryButton
            label={KEY_TEXT.forget}
            disabled={busy}
            onPress={() => {
              void send(null);
            }}
          />
        ) : null}
      </View>
      {view.status ? (
        <Text style={styles.saved} accessibilityLiveRegion="polite">
          {view.status}
        </Text>
      ) : null}
      {view.waiting ? <Hint>{view.waiting}</Hint> : null}
      <ErrorText>{error}</ErrorText>
    </FieldBlock>
  );
}

/** The one switch of OpenCode: off by default, and while it is off nothing else of OpenCode shows. */
function OfferSwitch({ project, settings }: { project: Project; settings: FactorySettings }) {
  const { busy, error, run } = useFactoryRequest(project.id);
  const change = (on: boolean) => {
    const { confirm, action } = offerChange(on, settings);
    if (confirm === null) return void run(action);
    Alert.alert(confirm, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Stop offering',
        style: 'destructive',
        onPress: () => {
          void run(action);
        },
      },
    ]);
  };
  return (
    <FieldBlock label={PROVIDER_FIELDS.offer} hint={OFFER_OPENCODE.hint}>
      <SwitchRow label={OFFER_OPENCODE.label} value={settings.opencodeOffered === true} disabled={busy} onChange={change} />
      <ErrorText>{error}</ErrorText>
    </FieldBlock>
  );
}

/**
 * The providers other than Claude Code: what this computer has of each, whether the project agreed to send its code there, the
 * offer of OpenCode (experimental) and, once it is offered, its program, its consent and the OpenRouter key.
 */
export function FactoryProviders(props: Props) {
  const { project, settings, providers, quota } = props;
  const [asking, setAsking] = useState<ConsentProvider | null>(null);
  const view = providersView(settings, providers, quota);
  return (
    <View>
      <Label>{PROVIDER_FIELDS.title}</Label>
      <ProviderLineBlock project={project} provider="codex" label={view.codexLabel} hint={view.codexHint} line={view.codex} props={props} ask={setAsking} />
      <OfferSwitch project={project} settings={settings} />
      {view.opencode ? (
        <>
          <ProviderLineBlock project={project} provider="opencode" label={view.opencodeLabel} hint={view.opencodeHint} line={view.opencode} props={props} ask={setAsking} />
          <OpenRouterKey project={project} saved={view.keySaved} unreadable={view.keyUnreadable} />
        </>
      ) : null}
      {asking ? <ProviderConsent project={project} provider={asking} onClose={() => setAsking(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { color: colors.text, fontSize: 15 },
  quota: { color: colors.textFaint, fontSize: 12 },
  row: { flexDirection: 'row' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  saved: { color: colors.running, fontSize: 13 },
});
