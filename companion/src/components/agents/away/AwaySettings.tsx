// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs of the desktop: the quota reserve with its hours, the morning summary, and what goes on while you are
// away. Each value is saved as it is changed, on the computer.

import { useState } from 'react';
import { View } from 'react-native';

import { useAgentRead, useAgentRequest } from '@/agents/api';
import { useBlurSave, type Saved } from '@/agents/away/useBlurSave';
import { openUnattended } from '@/agents/routes';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Field, Hint, Label, SelectRow } from '@/components/form';
import { Section } from '@/components/project/Section';
import { SettingRow } from '@/components/settings/found';
import { AWAY_IDS } from '@/settings/away-ids';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import type { UnattendedSettings } from '@axiboard/shared/remote/dto-agents-unattended';
import { BAD_TIME, CLOCK, ReadState, styles, TimeField } from './parts';

type Save = (change: Partial<UnattendedSettings>) => Promise<boolean>;
type Form = { settings: UnattendedSettings; save: Save; refuse: (why: string) => void };

function Percent({ label, value, onSave }: { label: string; value: number; onSave: (text: string) => Saved }) {
  const { text, setText, commit } = useBlurSave(String(value), onSave);
  return <Field value={text} onChangeText={setText} onBlur={commit} onSubmitEditing={commit} keyboardType="number-pad" maxLength={3} accessibilityLabel={label} />;
}

function Reserve({ settings, save, refuse }: Form) {
  const percent = (key: 'reserveDay' | 'reserveNight') => (text: string) => {
    const value = Number(text);
    if (Number.isInteger(value) && value >= 0 && value <= 100) return save({ [key]: value });
    else refuse('A percent is from 0 to 100.');
  };
  return (
    <>
      <SettingRow id={AWAY_IDS.byDay}>
        <Label>{AWAY_WORDS.byDay}</Label>
        <Percent label={AWAY_WORDS.byDayLabel} value={settings.reserveDay} onSave={percent('reserveDay')} />
        <Hint>{AWAY_WORDS.byDayText}</Hint>
      </SettingRow>
      <SettingRow id={AWAY_IDS.atNight}>
        <Label>{AWAY_WORDS.atNight}</Label>
        <Percent label={AWAY_WORDS.atNightLabel} value={settings.reserveNight} onSave={percent('reserveNight')} />
        <Hint>{AWAY_WORDS.atNightText}</Hint>
      </SettingRow>
    </>
  );
}

function Hours({ settings, save, refuse }: Form) {
  const time = (key: 'nightFrom' | 'nightTo' | 'morningAt') => (text: string) => {
    if (CLOCK.test(text) || (key === 'morningAt' && !text)) return save({ [key]: text });
    else refuse(BAD_TIME);
  };
  return (
    <>
      <SettingRow id={AWAY_IDS.nightHours}>
        <Label>{AWAY_WORDS.nightHours}</Label>
        <View style={styles.buttons}>
          <TimeField label={AWAY_WORDS.nightBegins} value={settings.nightFrom} onSave={time('nightFrom')} />
          <TimeField label={AWAY_WORDS.nightEnds} value={settings.nightTo} onSave={time('nightTo')} />
        </View>
      </SettingRow>
      <SettingRow id={AWAY_IDS.unread}>
        <Label>{AWAY_WORDS.unread}</Label>
        <SelectRow
          title={AWAY_WORDS.unread}
          choices={[
            { key: 'start', label: AWAY_WORDS.unreadStart },
            { key: 'hold', label: AWAY_WORDS.unreadHold },
          ]}
          selected={settings.unread}
          onSelect={(unread) => void save({ unread: unread === 'hold' ? 'hold' : 'start' })}
        />
      </SettingRow>
      <SettingRow id={AWAY_IDS.morning}>
        <Label>{AWAY_WORDS.morning}</Label>
        <TimeField label={AWAY_WORDS.morningLabel} value={settings.morningAt} onSave={time('morningAt')} />
        <Hint>{AWAY_WORDS.morningText}</Hint>
      </SettingRow>
    </>
  );
}

export function AwaySettings() {
  const read = useAgentRead('get-unattended-settings', []);
  const { run, error } = useAgentRequest();
  const [bad, setBad] = useState<string | null>(null);
  // The last answer given while the computer was there: offline, nothing says what it can do.
  const [had, setHad] = useState(read.supported);
  if (read.online && had !== read.supported) setHad(read.supported);
  // Gone only on a computer that has none: a lost connection must not take away what is being typed.
  if (!(read.online ? read.supported : had)) return null;
  const save: Save = async (change) => {
    setBad(null);
    return !!(await run('save-unattended-settings', [change]));
  };
  const form = read.data ? { settings: read.data, save, refuse: setBad } : null;
  return (
    <Section title={AWAY_WORDS.away}>
      <ReadState read={read} />
      {form ? (
        <>
          <Reserve {...form} />
          <Hours {...form} />
          <ErrorText>{bad ?? error}</ErrorText>
        </>
      ) : null}
      <SettingRow id={AWAY_IDS.queue}>
        <Label>{AWAY_WORDS.queue}</Label>
        <View style={styles.buttons}>
          <FactoryButton label="Show" accessibilityLabel={`Show: ${AWAY_WORDS.queue}`} onPress={openUnattended} />
        </View>
      </SettingRow>
    </Section>
  );
}
